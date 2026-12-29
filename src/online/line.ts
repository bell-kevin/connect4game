/**
 * The direct way to the other phone, using PeerJS. Its free public server
 * (0.peerjs.com) only introduces the two phones. After that they talk straight
 * to each other over WebRTC, the way video calls do. When their networks don't
 * allow that, the backup takes over (see mailbox.ts). Nothing to sign up for and
 * nothing to pay.
 *
 * PeerJS is loaded only when someone plays online, so the rest of the game
 * stays light. The lessons about phones that drop off come from Ten Thousand
 * (https://github.com/bell-kevin/ten-thousand).
 */
import type { DataConnection, Peer } from 'peerjs';
import { newToken } from './room.ts';
import type { Message } from './room.ts';
import type { Link } from './session.ts';

/** The free server is shared by many apps, so this game's names carry a prefix. */
const PREFIX = 'connect4-bk-';

/**
 * What's in the way right now:
 * server: this phone can't reach the free server (often: no internet).
 * nobody: the server doesn't know the other phone at the moment.
 * blocked: the server introduced them, but they can't reach each other.
 * busy: the server still holds on to this phone's old connection.
 * browser: this browser can't do it at all.
 */
export type Trouble = 'server' | 'nobody' | 'blocked' | 'busy' | 'browser' | null;

export interface LineEvents {
  open(link: Link): void;
  message(link: Link, raw: unknown): void;
  drop(link: Link): void;
  trouble(what: Trouble): void;
}

/** Keeps this phone reachable, or keeps calling the other one. */
export interface Line {
  /**
   * Call about once a second. 'now' while the other phone isn't answering at all, 'sometime' while the
   * backup is doing the work, and null when this way is fine.
   */
  tick(wanted: 'now' | 'sometime' | null): void;
  /** The page is back after being away, or on another network: old connections may be dead without saying so. */
  wake(): void;
  stop(): void;
}

/** Servers that tell a phone its own public address, which the other one needs to reach it. */
export const ADDRESS_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

const loadPeer = () => import('peerjs').then((m) => m.Peer);
const peerOptions = (token?: string) => ({ debug: 0, config: { iceServers: ADDRESS_SERVERS }, ...(token ? { token } : {}) });
const typeOf = (error: unknown): string => String((error as { type?: unknown } | null)?.type ?? '');

function linkOf(conn: DataConnection): Link {
  return {
    send: (message: Message) => {
      if (conn.open) void conn.send(message);
    },
    close: () => conn.close(),
  };
}

/** True once the line to the free server is up. */
function reachable(peer: Peer): boolean {
  if (peer.open) return true;
  // A phone that gets its old name back isn't greeted by the server, so PeerJS never says it's open.
  const { socket } = peer as unknown as { socket?: { _socket?: WebSocket } };
  return !peer.disconnected && socket?._socket?.readyState === 1;
}

/** The host's phone: waits under the game's code for the other phone to call. */
export function hostLine(code: string, token: string, events: LineEvents): Line {
  let peer: Peer | null = null;
  let stopped = false;
  let starting = false;
  /** When the present try to reach the server began, and how many have failed. */
  let since = 0;
  let fails = 0;
  let busy = false;

  const start = async () => {
    if (starting || stopped) return;
    starting = true;
    since = Date.now();
    try {
      const PeerClass = await loadPeer();
      if (stopped) return;
      peer?.destroy();
      const mine = new PeerClass(PREFIX + code, peerOptions(token));
      peer = mine;
      since = Date.now();
      mine.on('error', (error) => {
        const type = typeOf(error);
        if (peer !== mine || type === 'peer-unavailable' || type === 'webrtc') return;
        busy = type === 'unavailable-id';
        if (type === 'browser-incompatible') {
          stopped = true;
          events.trouble('browser');
        } else if (!reachable(mine)) events.trouble(busy ? 'busy' : 'server');
      });
      mine.on('connection', (conn) => {
        const link = linkOf(conn);
        let opened = false;
        const gone = () => {
          if (opened) events.drop(link);
          opened = false;
        };
        conn.on('open', () => {
          if (stopped) return conn.close();
          opened = true;
          events.open(link);
        });
        conn.on('data', (raw) => {
          if (opened) events.message(link, raw);
        });
        conn.on('close', gone);
        conn.on('error', gone);
      });
    } catch {
      events.trouble('server');
    } finally {
      starting = false;
    }
  };

  /** Asks for a fresh line to the server, keeping the links that work. */
  const refresh = () => {
    if (stopped || starting) return;
    since = Date.now();
    if (!peer || peer.destroyed) {
      void start();
      return;
    }
    try {
      if (!peer.disconnected) peer.disconnect();
      peer.reconnect();
    } catch {
      void start();
    }
  };

  void start();
  return {
    tick() {
      if (stopped || starting) return;
      const waited = Date.now() - since;
      if (peer && !peer.destroyed && reachable(peer)) {
        if (waited > 1000) {
          fails = 0;
          busy = false;
          events.trouble(null);
        }
        return;
      }
      const failed = !peer || peer.destroyed || peer.disconnected;
      // Try again soon at first and then less often; and don't wait forever for an answer.
      if (waited < (failed ? (busy ? 4000 : Math.min(1000 * 2 ** fails, 10_000)) : 12_000)) return;
      fails++;
      if (!failed) events.trouble('server');
      refresh();
    },
    wake() {
      fails = 0;
      refresh();
    },
    stop() {
      stopped = true;
      const last = peer;
      // Give a goodbye a moment to go out.
      setTimeout(() => last?.destroy(), 600);
    },
  };
}

const RETRY_MS = [300, 1000, 2000, 3000, 5000];
const HIDDEN_RETRY_MS = 15_000;
/** With the backup at work, a direct way is only tried a few more times. */
const SOMETIME_MS = 30_000;
const SOMETIME_TRIES = 6;
const HIDDEN_FOR_MS = 30 * 60_000;

/** The joining phone: calls the host's phone, and calls again whenever it stops answering. */
export function guestLine(code: string, events: LineEvents): Line {
  const peers = new Set<Peer>();
  let stopped = false;
  let calling = false;
  let tries = 0;
  let nextTry = 0;
  let hiddenSince = 0;

  const discard = (peer: Peer) => {
    peers.delete(peer);
    setTimeout(() => peer.destroy(), 400);
  };

  const call = async () => {
    if (calling || stopped) return;
    calling = true;
    const patience = tries === 0 ? 20_000 : 15_000;
    tries++;
    let peer: Peer | null = null;
    let done = false;
    /** The call is over: it got through, or here's why not. */
    const finish = (trouble: Trouble) => {
      if (done) return;
      done = true;
      calling = false;
      clearTimeout(timer);
      nextTry = Date.now() + (tries > 25 ? 10_000 : RETRY_MS[Math.min(tries - 1, RETRY_MS.length - 1)]);
      if (stopped) return;
      events.trouble(trouble);
      if (trouble === 'browser') stopped = true;
      if (trouble !== null && peer) discard(peer);
    };
    let introduced = false;
    const timer = setTimeout(() => finish(introduced ? 'blocked' : 'server'), patience);
    try {
      const PeerClass = await loadPeer();
      if (stopped || done) return;
      // A name of its own, so there's no need to ask the server for one first.
      const mine = new PeerClass(`${PREFIX}${code}-${newToken()}`, peerOptions());
      peer = mine;
      peers.add(mine);
      mine.on('open', () => {
        if (done || introduced) return;
        introduced = true;
        const conn = mine.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        const link = linkOf(conn);
        const gone = () => {
          finish('blocked');
          if (!peers.has(mine)) return;
          discard(mine);
          nextTry = 0;
          events.drop(link);
        };
        conn.on('open', () => {
          if (done || stopped) return conn.close();
          tries = 0;
          finish(null);
          events.open(link);
          // The server has done its part. Better routes may still turn up for a few seconds.
          setTimeout(() => { if (!mine.destroyed) mine.disconnect(); }, 12_000);
        });
        conn.on('data', (raw) => events.message(link, raw));
        conn.on('close', gone);
        conn.on('error', gone);
        // The path to the host has gone quiet: call again beside it, and use whichever works.
        conn.on('iceStateChanged', (state) => { if (state === 'disconnected' && peers.has(mine)) void call(); });
      });
      mine.on('error', (error) => {
        const type = typeOf(error);
        if (type === 'webrtc') return;
        finish(type === 'peer-unavailable' ? 'nobody' : type === 'browser-incompatible' ? 'browser' : 'server');
      });
    } catch {
      finish('server');
    }
  };

  void call();
  return {
    tick(wanted) {
      const now = Date.now();
      const hidden = document.visibilityState !== 'visible';
      if (!hidden) hiddenSince = 0;
      else if (!hiddenSince) hiddenSince = now;
      if (!wanted || now < nextTry) return;
      if (wanted === 'sometime' && (tries >= SOMETIME_TRIES || now < nextTry + SOMETIME_MS)) return;
      // In the background, call less often, and give up after a while. Coming back starts it again.
      if (hidden && (now - hiddenSince > HIDDEN_FOR_MS || now < nextTry + HIDDEN_RETRY_MS)) return;
      void call();
    },
    wake() {
      tries = 0;
      nextTry = 0;
      void call();
    },
    stop() {
      stopped = true;
      const all = [...peers];
      setTimeout(() => all.forEach((peer) => peer.destroy()), 600);
    },
  };
}

/** Whether the free server answers this phone. */
export async function reachesServer(waitMs: number): Promise<boolean> {
  let peer: Peer | null = null;
  try {
    const PeerClass = await loadPeer();
    peer = new PeerClass(`${PREFIX}check-${newToken()}`, { debug: 0 });
    return await new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), waitMs);
      peer!.once('open', () => resolve(true));
      peer!.once('error', () => resolve(false));
    });
  } catch {
    return false;
  } finally {
    peer?.destroy();
  }
}
