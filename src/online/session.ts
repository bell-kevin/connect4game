/**
 * One phone's side of an online game: who is on the other end, whether they're
 * still there, and keeping the two copies of the game the same.
 *
 * It knows nothing about the network beyond the small Link interface, and
 * nothing about React, so the tests can drive two of them against each other
 * and cut the line wherever they like.
 */
import { other } from '../engine/rules.ts';
import type { Player } from '../engine/rules.ts';
import { cleanName } from '../lib/match.ts';
import {
  HOST, PROTOCOL, canTakeBack, compare, dropIn, lastMover, momentOf, nextGame, readMessage, stateOf, takeBack,
} from './room.ts';
import type { ByeReason, Message, Room, Sync } from './room.ts';

/** One connection to the other phone. There can be more than one, which does no harm. */
export interface Link {
  /** Above 1 for a roundabout way, on which the phones speak up less often. */
  readonly pace?: number;
  send(message: Message): void;
  close(): void;
}

/** Both phones speak up this often, so silence means something. */
export const BEAT_MS = 4000;
/** Silent for this long: the other phone counts as away, and the joining phone starts a new connection beside the old one. */
export const QUIET_MS = 10_000;
/** Silent for this long: the connection is dead even if it still looks open. */
export const DEAD_MS = 18_000;

export interface SessionEvents {
  now(): number;
  /** Something to show has changed. */
  changed(): void;
  /** The game is over for this phone; `name` is who has the seat, if that's why. */
  ended(why: ByeReason, name: string): void;
}

interface Line {
  link: Link;
  /** True once the other end has shown it belongs in this game. */
  known: boolean;
  heardAt: number;
  saidAt: number;
}

const paceOf = (line: Line): number => line.link.pace ?? 1;

export class Session {
  room: Room;
  /** True while this page is on screen. */
  here = true;
  /** What the other phone last said about itself. */
  theirs: { here: boolean; ask: string | null; again: number } = { here: false, ask: null, again: 0 };
  /** Asks for the seat of a player who is away (after they've said yes to that). */
  take = false;
  /** The moment at which the other player said no to taking a disc back. */
  private refusedAt = '';
  private lines: Line[] = [];
  private tickAt = 0;
  private over = false;
  /** The numbers of the last message sent and the last one heard. */
  private said = 0;
  private heard = 0;
  private readonly events: SessionEvents;

  constructor(room: Room, events: SessionEvents) {
    this.room = room;
    this.events = events;
    this.tickAt = events.now();
  }

  get them(): Player {
    return other(this.room.me);
  }

  /** The other phone answered not long ago. */
  get linked(): boolean {
    const now = this.events.now();
    return this.lines.some((l) => l.known && now - l.heardAt <= QUIET_MS * paceOf(l));
  }

  /** ... and straight from one phone to the other. */
  get direct(): boolean {
    const now = this.events.now();
    return this.lines.some((l) => l.known && paceOf(l) === 1 && now - l.heardAt <= QUIET_MS);
  }

  get theyAreHere(): boolean {
    return this.linked && this.theirs.here;
  }

  /* ---------------- the connection ---------------- */

  /** A connection to the other phone has just opened. */
  open(link: Link): void {
    if (this.over) return link.close();
    this.lines.push({ link, known: false, heardAt: this.events.now(), saidAt: 0 });
    // The joining phone speaks first; the host answers once it knows who it is.
    if (this.room.me !== HOST) this.say(link, true);
  }

  /** The other end has just turned up on a connection that was already open. */
  greet(link: Link): void {
    if (this.lines.some((l) => l.link === link)) this.say(link, true);
  }

  /** A connection has closed or failed. */
  drop(link: Link): void {
    const before = this.lines.length;
    this.lines = this.lines.filter((l) => l.link !== link);
    if (this.lines.length !== before) this.events.changed();
  }

  receive(link: Link, raw: unknown): void {
    const line = this.lines.find((l) => l.link === link);
    const message = readMessage(raw);
    if (!line || !message || this.over) return;
    if (message.t === 'bye') {
      // A connection this phone has already replaced has no say any more.
      if (this.room.me === HOST && !line.known) return;
      this.end(message.why, message.name ?? '');
      return;
    }
    if (message.v !== PROTOCOL) {
      this.refuse(line, 'version');
      if (this.room.me !== HOST) this.end('version', '');
      return;
    }
    if (this.room.me === HOST && !line.known && !this.seat(line, message)) return;
    line.known = true;
    line.heardAt = this.events.now();
    this.hear(message, link);
  }

  /** Decides whether the phone that's calling gets the other seat. */
  private seat(line: Line, message: Sync): boolean {
    const { token } = message;
    if (!token || token.length < 8) return false;
    const { guest, table } = this.room;
    if (guest !== null && guest !== token) {
      const begun = table.moves.length > 0 || table.game > 1;
      const name = this.room.names[this.them - 1];
      if (this.theyAreHere) {
        this.refuse(line, 'full', name);
        return false;
      }
      // Their page may still be open somewhere behind, like in the browser of a chat app.
      if ((begun || this.linked) && !message.take) {
        this.refuse(line, 'taken', name);
        return false;
      }
    }
    // The same phone may be on two connections at once. A new player means the old one has lost the seat.
    if (guest !== token) {
      for (const old of this.lines.filter((l) => l !== line && l.known)) this.refuse(old, 'taken', message.name);
      this.heard = 0;
      this.theirs = { here: message.here, ask: null, again: 0 };
      this.change({ guest: token });
    }
    return true;
  }

  private hear(message: Sync, link: Link): void {
    const { room } = this;
    this.take = false;
    const before = momentOf(room.table);
    // Something said earlier may arrive later over the slower connection. Only the game itself can still use it.
    const late = message.n < this.heard;
    if (!late) {
      this.heard = message.n;
      this.theirs = { here: message.here, ask: message.ask, again: message.again };
    }

    const names: [string, string] = [room.names[0], room.names[1]];
    if (!late) names[this.them - 1] = message.name;
    let { table } = room;
    const ahead = compare(message.table, table);
    // Two different copies of the same moment can't come up in normal play. If they ever do, the host's stands.
    if (ahead > 0 || (ahead === 0 && room.me !== HOST && String(message.table.moves) !== String(table.moves))) table = message.table;
    const refused = room.ask !== null && message.no === room.ask;
    if (refused) this.refusedAt = room.ask!;
    this.change({ met: true, names, table, ...(refused ? { ask: null } : {}) });
    this.maybeNext();

    if (message.ping || ahead < 0) this.say(link);
    else if (momentOf(this.room.table) !== before) this.tell();
    this.events.changed();
  }

  /** Once both players want another game, both phones start the same one. */
  private maybeNext(): void {
    const { table, again } = this.room;
    if (again === table.game && this.theirs.again === table.game && stateOf(table).over) this.change({ table: nextGame(table) });
  }

  private change(patch: Partial<Room>): void {
    const table = patch.table ?? this.room.table;
    // A question about the last disc is only good until the game moves on.
    const moved = momentOf(table) !== momentOf(this.room.table);
    this.room = { ...this.room, ...(moved ? { ask: null, no: null } : {}), ...patch, table, at: this.events.now() };
  }

  private say(link: Link, ping = false): void {
    const { me, token, names, table, ask, no, again } = this.room;
    this.said = Math.max(this.said + 1, this.events.now());
    const message: Sync = { t: 'sync', v: PROTOCOL, n: this.said, name: names[me - 1], here: this.here, table, ask, no, again };
    if (me !== HOST) message.token = token;
    if (ping) message.ping = true;
    if (this.take) message.take = true;
    const line = this.lines.find((l) => l.link === link);
    if (line) line.saidAt = this.events.now();
    try {
      link.send(message);
    } catch {
      /* a broken connection is noticed by its silence */
    }
  }

  /** Tells the other phone how things stand here. */
  tell(ping = false): void {
    for (const l of this.lines) if (l.known || this.room.me !== HOST) this.say(l.link, ping);
  }

  private close(line: Line): void {
    this.lines = this.lines.filter((l) => l !== line);
    line.link.close();
  }

  private refuse(line: Line, why: ByeReason, name = ''): void {
    line.link.send({ t: 'bye', why, name });
    this.lines = this.lines.filter((l) => l !== line);
    // Give the message a moment to arrive before hanging up.
    setTimeout(() => line.link.close(), 500);
  }

  /** Call about once a second. */
  tick(): void {
    const now = this.events.now();
    // After a sleep, give the other phone a moment to be heard before calling its connection dead.
    if (now - this.tickAt > BEAT_MS) for (const l of this.lines) l.heardAt = Math.max(l.heardAt, now - QUIET_MS * paceOf(l));
    this.tickAt = now;
    for (const l of this.lines) if ((l.known || this.room.me !== HOST) && now - l.saidAt >= BEAT_MS * paceOf(l)) this.say(l.link);
    const dead = this.lines.filter((l) => now - l.heardAt > DEAD_MS * paceOf(l));
    dead.forEach((l) => this.close(l));
    this.events.changed();
  }

  /** The page went to the background or came back. */
  setHere(here: boolean): void {
    this.here = here;
    this.tell(here);
  }

  /** Closes the page's side without ending the game, so it can be picked up again. */
  pause(): void {
    this.over = true;
    for (const l of [...this.lines]) this.close(l);
  }

  private end(why: ByeReason, name: string): void {
    if (this.over) return;
    this.pause();
    this.events.ended(why, name);
  }

  /* ---------------- what the player does ---------------- */

  /** Drops this player's disc. Works without a connection too: the other phone gets it when it's back. */
  play(col: number): boolean {
    const { me, table } = this.room;
    if (this.over || stateOf(table).toMove !== me) return false;
    const next = dropIn(table, col);
    return next !== null && this.update({ table: next });
  }

  private update(patch: Partial<Room>): boolean {
    this.change(patch);
    this.maybeNext();
    this.tell();
    this.events.changed();
    return true;
  }

  get canAsk(): boolean {
    const { me, table } = this.room;
    return canTakeBack(table) && lastMover(table) === me;
  }

  /** The other player wants their last disc back. */
  get asked(): boolean {
    const { table, no } = this.room;
    const moment = momentOf(table);
    return this.theirs.ask === moment && no !== moment && canTakeBack(table) && lastMover(table) === this.them;
  }

  get refused(): boolean {
    return this.refusedAt === momentOf(this.room.table);
  }

  askBack(): void {
    if (this.canAsk && !this.refused) this.update({ ask: momentOf(this.room.table) });
  }

  answerBack(yes: boolean): void {
    if (!this.asked) return;
    const { table } = this.room;
    this.update(yes ? { table: takeBack(table) } : { no: momentOf(table) });
  }

  again(): void {
    if (stateOf(this.room.table).over) this.update({ again: this.room.table.game });
  }

  rename(name: string): void {
    const names: [string, string] = [this.room.names[0], this.room.names[1]];
    names[this.room.me - 1] = cleanName(name);
    this.update({ names });
  }

  filed(game: number): void {
    this.room = { ...this.room, filed: game };
  }

  /** Ends the game for both players. */
  leave(): void {
    for (const l of this.lines) {
      try {
        l.link.send({ t: 'bye', why: 'left' });
      } catch {
        /* they'll see that nobody answers */
      }
    }
    const lines = this.lines;
    this.lines = [];
    this.over = true;
    setTimeout(() => lines.forEach((l) => l.link.close()), 400);
  }
}
