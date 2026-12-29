/**
 * Stand in for the free public services, so the tests don't lean on them and can
 * take them down.
 */
import type { BrowserContext, WebSocketRoute } from '@playwright/test';

interface Client { token: string; socket: WebSocketRoute }
interface Envelope { type: string; src: string; dst: string; payload?: unknown }

/**
 * PeerJS's server. It follows the rules of the real one (peers/peerjs-server): a
 * name belongs to whoever registers it first, the same secret gets it back, and a
 * message for someone who isn't there waits five seconds.
 */
class Introductions {
  private clients = new Map<string, Client>();
  private waiting: { message: Envelope; timer: NodeJS.Timeout }[] = [];
  private up = true;
  /** Set to make the server miss that a page has gone, as it does when a phone loses its signal. */
  forgetful = false;
  /** Set to leave out the addresses, so the two can never reach each other directly. */
  blocked = false;

  goDown(): void {
    this.up = false;
    for (const { socket } of this.clients.values()) void socket.close();
    this.clients.clear();
  }

  comeUp(): void { this.up = true; }

  accept(socket: WebSocketRoute): void {
    if (!this.up) return void socket.close();
    const query = new URL(socket.url()).searchParams;
    const id = query.get('id')!;
    const token = query.get('token')!;
    const known = this.clients.get(id);
    if (known && known.token !== token) {
      socket.send(JSON.stringify({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } }));
      return void socket.close();
    }
    this.clients.set(id, { token, socket });
    // The real server doesn't greet someone who is only coming back.
    if (!known) socket.send(JSON.stringify({ type: 'OPEN' }));
    socket.onMessage((text) => {
      const message = { ...(JSON.parse(String(text)) as Envelope), src: id };
      if (message.type !== 'HEARTBEAT') this.pass(message);
    });
    socket.onClose(() => {
      if (!this.forgetful && this.clients.get(id)?.socket === socket) this.clients.delete(id);
    });
    const mine = this.waiting.filter((w) => w.message.dst === id);
    this.waiting = this.waiting.filter((w) => w.message.dst !== id);
    for (const { message, timer } of mine) {
      clearTimeout(timer);
      this.pass(message);
    }
  }

  private pass(message: Envelope): void {
    if (this.blocked && message.type === 'CANDIDATE') return;
    const to = this.clients.get(message.dst);
    if (to) {
      to.socket.send(JSON.stringify(message));
      return;
    }
    const timer = setTimeout(() => {
      this.waiting = this.waiting.filter((w) => w.message !== message);
      this.clients.get(message.src)?.socket.send(JSON.stringify({ type: 'EXPIRE', src: message.dst, dst: message.src }));
    }, 5000);
    this.waiting.push({ message, timer });
  }
}


/** The public relays: they hand every event to whoever listens for its topic, and keep nothing. */
class Relays {
  private listeners = new Map<WebSocketRoute, { name: string; topics: string[] }>();
  private up = true;
  /** How many messages have gone through. */
  passed = 0;

  goDown(): void {
    this.up = false;
    for (const socket of this.listeners.keys()) void socket.close();
    this.listeners.clear();
  }

  comeUp(): void { this.up = true; }

  accept(socket: WebSocketRoute): void {
    if (!this.up) return void socket.close();
    socket.onMessage((text) => {
      const [type, a, b] = JSON.parse(String(text)) as [string, unknown, unknown];
      if (type === 'REQ') this.listeners.set(socket, { name: a as string, topics: (b as Record<string, string[]>)['#x'] });
      if (type !== 'EVENT') return;
      const event = a as { id: string; pubkey: string; sig: string; kind: number; tags: string[][] };
      if (!/^[0-9a-f]{64}$/.test(event.id) || !/^[0-9a-f]{64}$/.test(event.pubkey) || !/^[0-9a-f]{128}$/.test(event.sig)) throw new Error('A relay would turn this event down');
      this.passed++;
      for (const [to, { name, topics }] of this.listeners) {
        if (event.tags.some(([tag, value]) => tag === 'x' && topics.includes(value))) to.send(JSON.stringify(['EVENT', name, event]));
      }
    });
    socket.onClose(() => this.listeners.delete(socket));
  }
}

export class Services {
  introductions = new Introductions();
  relays = new Relays();

  async serve(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(/^wss:\/\//, (socket) => {
      if (new URL(socket.url()).hostname === '0.peerjs.com') this.introductions.accept(socket);
      else this.relays.accept(socket);
    });
  }

  goDown(): void { this.introductions.goDown(); this.relays.goDown(); }
  comeUp(): void { this.introductions.comeUp(); this.relays.comeUp(); }
}

/** Lets a test cut the connection between two pages without either being told. */
export function breakableLinks(): void {
  if (typeof RTCDataChannel === 'undefined') return;
  const dead = new WeakSet<RTCDataChannel>();
  const all = new Set<RTCDataChannel>();
  const send = RTCDataChannel.prototype.send as (this: RTCDataChannel, data: string) => void;
  RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: unknown) {
    all.add(this);
    if (!dead.has(this)) send.call(this, data as string);
  };
  const listen = RTCDataChannel.prototype.addEventListener;
  RTCDataChannel.prototype.addEventListener = function (this: RTCDataChannel, type: string, listener: unknown, options?: unknown) {
    all.add(this);
    const guarded = (event: Event) => {
      if (type !== 'message' || !dead.has(this)) (listener as (event: Event) => void)(event);
    };
    listen.call(this, type, guarded, options as AddEventListenerOptions);
  } as typeof listen;
  (window as unknown as { cut: () => void }).cut = () => all.forEach((channel) => dead.add(channel));
}
