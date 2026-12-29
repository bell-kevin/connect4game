/**
 * The backup way to the other phone, for when the two can't reach each other
 * directly. That's common when one is on mobile data and the other at home.
 *
 * Messages go through public Nostr relays: small message boards that anyone may
 * use without an account, run by many different people. Each message is
 * encrypted with a key made from the game's code, and marked as one the relays
 * pass on but don't keep. Several relays carry each message, so one that's down
 * doesn't matter. https://github.com/nostr-protocol/nips/blob/master/01.md
 *
 * (Free TURN relays, the usual answer to this, need an account, and the one
 * that doesn't, Open Relay, didn't answer from any network it was tried on in
 * December 2026.)
 */
import { HOST } from './room.ts';
import type { Message } from './room.ts';
import type { Player } from '../engine/rules.ts';
import type { Link } from './session.ts';

export const RELAYS = ['wss://relay.primal.net', 'wss://nos.lol', 'wss://offchain.pub', 'wss://relay.snort.social'];
/** An "ephemeral" kind of event: relays hand it on and forget it. */
const KIND = 24_444;
/** This route is slower and shared with others, so the phones speak up less often on it. */
const PACE = 2.5;
const ROUNDS = 150_000;

export interface MailboxEvents {
  open(link: Link): void;
  message(link: Link, raw: unknown): void;
  drop(link: Link): void;
  /** The host has just turned up: say hello again. */
  greet(link: Link): void;
}

export interface Mailbox {
  /** At least one relay is listening. */
  readonly up: boolean;
  tick(): void;
  /** The page is back after being away: start the connections afresh. */
  wake(): void;
  stop(): void;
}

interface Envelope {
  to: string;
  from: string;
  /** Goes up with every message, so a late one is noticed. */
  n: number;
  /** The message, or nothing at all when the host only says that it's there. */
  m?: Message;
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const utf8 = (text: string) => new TextEncoder().encode(text);

/** From the code: the key that locks the messages, and the name of the board they're left on. */
export async function keysFor(code: string): Promise<{ key: CryptoKey; topic: string }> {
  const secret = await crypto.subtle.importKey('raw', utf8(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: utf8('connect4-bk/1'), iterations: ROUNDS }, secret, 384,
  ));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, topic: hex(bits.slice(32)) };
}

export async function lock(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(JSON.stringify(value))));
  return btoa(String.fromCharCode(...iv, ...locked));
}

/** Opens a locked message, or returns null when it isn't one of this game's. */
export async function unlock(key: CryptoKey, text: unknown): Promise<unknown> {
  try {
    if (typeof text !== 'string' || text.length > 4000) return null;
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}

export function mailbox(code: string, me: Player, events: MailboxEvents, relays: readonly string[] = RELAYS): Mailbox {
  const self = me === HOST ? 'host' : hex(crypto.getRandomValues(new Uint8Array(8)));
  const sockets = new Map<string, { socket: WebSocket; fails: number; retryAt: number }>();
  /** The other phones heard here, and the link that stands for each. */
  const links = new Map<string, Link>();
  const latest = new Map<string, number>();
  const seen = new Set<string>();
  let stopped = false;
  let count = 0;
  let ready: { key: CryptoKey; topic: string; sign: (content: string) => Promise<string> } | null = null;

  const isUp = () => [...sockets.values()].some((s) => s.socket.readyState === 1);

  const post = async (to: string, m?: Message) => {
    if (!ready || stopped) return;
    count = Math.max(count + 1, Date.now());
    const envelope: Envelope = { to, from: self, n: count, ...(m ? { m } : {}) };
    const text = await ready.sign(await lock(ready.key, envelope));
    for (const { socket } of sockets.values()) if (socket.readyState === 1) socket.send(text);
  };

  const linkTo = (them: string): Link => {
    const link: Link = {
      pace: PACE,
      send: (m) => void post(them, m).catch(() => {}),
      close: () => {
        if (links.get(them) !== link) return;
        links.delete(them);
        events.drop(link);
      },
    };
    links.set(them, link);
    events.open(link);
    return link;
  };

  const hello = () => {
    if (me === HOST) {
      void post('*').catch(() => {});
      return;
    }
    const link = links.get('host');
    if (link) events.greet(link);
    else linkTo('host');
  };

  const read = async (data: unknown) => {
    let parts: unknown;
    try { parts = JSON.parse(String(data)); } catch { return; }
    if (!Array.isArray(parts) || parts[0] !== 'EVENT' || !ready) return;
    const event = parts[2] as { id?: unknown; content?: unknown } | undefined;
    if (typeof event?.id !== 'string' || seen.has(event.id)) return;
    seen.add(event.id);
    if (seen.size > 600) for (const id of [...seen].slice(0, 300)) seen.delete(id);

    const e = (await unlock(ready.key, event.content)) as Partial<Envelope> | null;
    if (stopped || !e || typeof e.from !== 'string' || typeof e.n !== 'number' || e.from === self) return;
    if ((e.to !== self && e.to !== '*') || (me === HOST) === (e.from === 'host') || e.n <= (latest.get(e.from) ?? 0)) return;
    latest.set(e.from, e.n);
    if (e.m === undefined) hello();
    else events.message(links.get(e.from) ?? linkTo(e.from), e.m);
  };

  const connect = (url: string, fails = 0) => {
    if (stopped || !ready) return;
    const socket = new WebSocket(url);
    const entry = { socket, fails: fails + 1, retryAt: Date.now() + Math.min(2000 * 2 ** fails, 60_000) };
    sockets.set(url, entry);
    socket.onopen = () => {
      if (stopped || sockets.get(url) !== entry) return socket.close();
      entry.fails = 0;
      socket.send(JSON.stringify(['REQ', 'game', { kinds: [KIND], '#x': [ready!.topic], since: Math.floor(Date.now() / 1000) - 20 }]));
      hello();
    };
    socket.onmessage = (event) => void read(event.data);
  };

  const begin = async () => {
    const [{ schnorr, utils }, keys] = await Promise.all([import('@noble/secp256k1'), keysFor(code)]);
    // Relays want every message signed. A key made up for this visit says nothing about who it is.
    const secret = utils.randomSecretKey();
    const pubkey = hex(schnorr.getPublicKey(secret));
    const sign = async (content: string) => {
      const created_at = Math.floor(Date.now() / 1000);
      const tags = [['x', keys.topic]];
      const id = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(JSON.stringify([0, pubkey, created_at, KIND, tags, content]))));
      const sig = hex(await schnorr.signAsync(id, secret));
      return JSON.stringify(['EVENT', { id: hex(id), pubkey, created_at, kind: KIND, tags, content, sig }]);
    };
    if (stopped) return;
    ready = { ...keys, sign };
    relays.forEach((url) => connect(url));
  };
  begin().catch(() => { /* an old browser without what this needs: the direct way is all there is */ });

  return {
    get up() { return isUp(); },
    tick() {
      if (stopped || !ready) return;
      const now = Date.now();
      for (const [url, { socket, fails, retryAt }] of sockets) {
        if (socket.readyState > 1 && now >= retryAt) connect(url, fails);
      }
      if (me !== HOST && isUp() && !links.has('host')) linkTo('host');
    },
    wake() {
      for (const [url, { socket }] of sockets) {
        connect(url);
        socket.close();
      }
    },
    stop() {
      // Let a goodbye that's still being locked go out first.
      setTimeout(() => {
        stopped = true;
        for (const { socket } of sockets.values()) socket.close();
      }, 400);
      for (const link of [...links.values()]) link.close();
    },
  };
}

/** Whether a message gets through this way from here, tried out between two ends on this page. */
export async function mailboxWorks(waitMs: number): Promise<boolean> {
  const code = `CHECK${hex(crypto.getRandomValues(new Uint8Array(8)))}`;
  return new Promise<boolean>((resolve) => {
    const boxes: Mailbox[] = [];
    const finish = (works: boolean) => {
      clearTimeout(timer);
      boxes.forEach((b) => b.stop());
      resolve(works);
    };
    const timer = setTimeout(() => finish(false), waitMs);
    const quiet: MailboxEvents = { open() {}, message() {}, drop() {}, greet() {} };
    const ping: Message = { t: 'bye', why: 'left' };
    boxes.push(mailbox(code, 1, { ...quiet, message: () => finish(true) }));
    boxes.push(mailbox(code, 2, { ...quiet, open: (link) => link.send(ping), greet: (link) => link.send(ping) }));
  });
}
