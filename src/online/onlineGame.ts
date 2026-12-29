/**
 * An online game as the page sees it: the session, its connections, the copy kept
 * on this phone, and what the browser says about the page (in the background,
 * back again, on another network). React only reads the snapshots it makes.
 */
import type { GameState, Player } from '../engine/rules.ts';
import type { PastGame } from '../lib/match.ts';
import { load, save } from '../lib/storage.ts';
import { guestLine, hostLine } from './line.ts';
import type { Line, Trouble } from './line.ts';
import { mailbox } from './mailbox.ts';
import type { Mailbox } from './mailbox.ts';
import { HOST, momentOf, newCode, newRoom, pastGameOf, readRoom, scoreOf, starterOf, stateOf } from './room.ts';
import type { ByeReason, Room, Table } from './room.ts';
import { Session } from './session.ts';
import type { Link } from './session.ts';

export const ROOM_KEY = 'connect4:online';
export const NAME_KEY = 'connect4:name';

/** Away from the page for at least this long: the old connection may have died without saying so. */
const AWAY_MS = 3000;
/** Without a direct connection for this long, the backup starts; and it rests once the direct one has held up. */
const BACKUP_AFTER_MS = 3000;
const BACKUP_REST_MS = 20_000;

export type Ended = ByeReason | 'elsewhere' | null;

/** Everything the page shows. A new one is made only when something in it has changed. */
export interface View {
  code: string;
  me: Player;
  names: readonly [string, string];
  table: Table;
  state: GameState;
  starter: Player;
  score: readonly [number, number];
  /** The two phones have been in touch at some point. */
  met: boolean;
  /** The other phone answers right now. */
  linked: boolean;
  /** ... and its player has the game on screen. */
  theyAreHere: boolean;
  trouble: Trouble;
  ended: Ended;
  /** For 'full' and 'taken': who has the seat. */
  holder: string;
  /** This player has asked to take back the last disc, and is waiting to hear. */
  asking: boolean;
  /** The other player said no to that, about the disc now on the board. */
  refused: boolean;
  /** The other player wants to take back the last disc. */
  asked: boolean;
  canAsk: boolean;
  iWantMore: boolean;
  theyWantMore: boolean;
  /** How the two phones are connected right now. */
  path: 'direct' | 'backup' | null;
}

export const savedRoom = (): Room | null => readRoom(load(ROOM_KEY), Date.now());
const forget = () => save(ROOM_KEY, null);

export class OnlineGame {
  private session: Session;
  private line: Line | null = null;
  private backup: Mailbox | null = null;
  /** Since when the direct connection has been working, or not working. */
  private directSince = 0;
  private noDirectSince = 0;
  private view: View;
  private listeners = new Set<() => void>();
  private trouble: Trouble = null;
  private ended: Ended = null;
  private holder = '';
  private stopWork: (() => void) | null = null;
  /** True until the free server has accepted this game's code for the first time. */
  private brandNew = false;
  /** Called once for each finished game. */
  private readonly onFinished: (game: PastGame) => void;

  constructor(room: Room, onFinished: (game: PastGame) => void) {
    this.onFinished = onFinished;
    this.session = this.makeSession(room);
    this.view = this.look();
  }

  static host(name: string, onFinished: (game: PastGame) => void): OnlineGame {
    const game = new OnlineGame(newRoom(newCode(), HOST, name, Date.now()), onFinished);
    game.brandNew = true;
    return game;
  }

  /** Joins a game, or goes back to it when this phone was in it before. */
  static join(code: string, name: string, onFinished: (game: PastGame) => void): OnlineGame {
    const saved = savedRoom();
    return new OnlineGame(saved?.code === code ? saved : newRoom(code, 2, name, Date.now()), onFinished);
  }

  private makeSession(room: Room): Session {
    return new Session(room, {
      now: Date.now,
      changed: () => this.refresh(),
      ended: (why, name) => this.finish(why, name),
    });
  }

  /* ---------------- for React ---------------- */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = (): View => this.view;

  private look(): View {
    const { session } = this;
    const { code, me, names, table, met, ask, again } = session.room;
    const old = this.view as View | undefined;
    const same = old?.table === table;
    return {
      code, me, names, table, met,
      state: same ? old.state : stateOf(table),
      starter: starterOf(table.game),
      score: same ? old.score : scoreOf(table),
      linked: session.linked,
      theyAreHere: session.theyAreHere,
      trouble: this.troubleNow(),
      ended: this.ended,
      holder: this.holder,
      asking: ask === momentOf(table),
      refused: session.refused,
      asked: session.asked,
      canAsk: session.canAsk,
      iWantMore: again === table.game,
      theyWantMore: session.theirs.again === table.game,
      path: session.direct ? 'direct' : session.linked ? 'backup' : null,
    };
  }

  /** While the backup is listening, what's wrong with the direct way is nobody's worry. */
  private troubleNow(): Trouble {
    if (this.trouble === null || !this.backup?.up) return this.trouble;
    return this.session.room.me === HOST ? null : 'nobody';
  }

  private refresh(): void {
    const next = this.look();
    const keys = Object.keys(next) as (keyof View)[];
    if (keys.every((k) => Object.is(next[k], this.view[k]))) return;
    const { room } = this.session;
    if (!this.ended && this.stopWork) {
      if (next.state.over && room.filed < room.table.game) {
        this.onFinished(pastGameOf(room, Date.now())!);
        this.session.filed(room.table.game);
      }
      this.keep();
    }
    this.view = next;
    this.listeners.forEach((l) => l());
  }

  private keep(): void {
    const { path } = this.view;
    const backup = path === null ? this.session.room.backup : path === 'backup';
    save(ROOM_KEY, { ...this.session.room, backup, at: Date.now() });
  }

  /* ---------------- starting and stopping ---------------- */

  /** Connects. Returns the way to stop again; the game itself is kept. */
  start(): () => void {
    if (this.stopWork) return this.stopWork;
    let hiddenAt = document.visibilityState === 'visible' ? 0 : Date.now();
    this.session.here = !hiddenAt;

    const onVisibility = () => {
      const here = document.visibilityState === 'visible';
      const away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = here ? 0 : hiddenAt || Date.now();
      if (!here) this.keep();
      this.session.setHere(here);
      if (here && away >= AWAY_MS) wake();
    };
    const wake = () => {
      this.line?.wake();
      this.backup?.wake();
    };
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) wake(); };
    const onLeave = () => this.session.setHere(false);

    let beats = 0;
    const timer = window.setInterval(() => {
      this.session.tick();
      this.line?.tick(this.session.direct ? null : this.session.linked ? 'sometime' : 'now');
      this.mindBackup();
      // Now and then, note that the game is still open here.
      if (++beats % 5 === 2) this.keep();
    }, 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('online', wake);

    const letGo = this.holdHere();
    this.stopWork = () => {
      this.stopWork = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('online', wake);
      letGo();
      this.line?.stop();
      this.line = null;
      this.backup?.stop();
      this.backup = null;
    };
    this.directSince = 0;
    this.noDirectSince = Date.now() - (this.session.room.backup ? BACKUP_AFTER_MS : 0);
    this.keep();
    this.connect();
    return this.stopWork;
  }

  /** What both ways to the other phone report to the session. */
  private links() {
    return {
      open: (link: Link) => this.session.open(link),
      message: (link: Link, raw: unknown) => this.session.receive(link, raw),
      drop: (link: Link) => this.session.drop(link),
      greet: (link: Link) => this.session.greet(link),
    };
  }

  /** Runs the backup while there's no direct connection, and for a little while after. */
  private mindBackup(): void {
    const now = Date.now();
    if (this.session.direct) {
      this.directSince ||= now;
      this.noDirectSince = 0;
      if (this.backup && now - this.directSince > BACKUP_REST_MS) {
        this.backup.stop();
        this.backup = null;
      }
    } else {
      this.directSince = 0;
      this.noDirectSince ||= now;
      const { code, me } = this.session.room;
      if (!this.backup && (now - this.noDirectSince >= BACKUP_AFTER_MS || this.trouble === 'browser')) this.backup = mailbox(code, me, this.links());
    }
    this.backup?.tick();
  }

  private connect(): void {
    this.line?.stop();
    const { code, token, me } = this.session.room;
    let mine: Line | null = null;
    const events = {
      ...this.links(),
      trouble: (what: Trouble) => {
        if (mine !== null && this.line !== mine) return;
        // Someone else's game already has this brand new code: take another one.
        if (what === 'busy' && this.brandNew) {
          this.session.room = { ...this.session.room, code: newCode() };
          this.connect();
          return;
        }
        if (what === null) this.brandNew = false;
        this.trouble = what;
        this.refresh();
      },
    };
    mine = me === HOST ? hostLine(code, token, events) : guestLine(code, events);
    this.line = mine;
    this.refresh();
  }

  /**
   * Tabs of one browser share the saved game, so only one may play it: the one
   * opened last. The browser's own locks see to that, and let go when a tab closes.
   */
  private holdHere(): () => void {
    if (!('locks' in navigator)) return () => {};
    let release = () => {};
    let letGo = false;
    navigator.locks
      .request(ROOM_KEY, { steal: true }, () => new Promise<void>((resolve) => {
        release = resolve;
        if (letGo) resolve();
      }))
      .catch(() => { if (!letGo) this.finish('elsewhere', ''); });
    return () => {
      letGo = true;
      release();
    };
  }

  private finish(why: Exclude<Ended, null>, name: string): void {
    if (this.ended) return;
    this.session.pause();
    this.stopWork?.();
    this.ended = why;
    this.holder = name;
    // The other tab, or the player who has the seat, may still need the saved copy.
    if (why === 'left' || why === 'full') forget();
    this.refresh();
  }

  /** Plays on here after another tab or another phone took over. */
  playHere(): void {
    if (!this.ended) return;
    const take = this.ended === 'taken';
    this.ended = null;
    this.holder = '';
    this.trouble = null;
    const { room } = this.session;
    const saved = savedRoom();
    this.session = this.makeSession(saved?.code === room.code ? saved : room);
    this.session.take = take;
    this.start();
    this.refresh();
  }

  /* ---------------- what the player does ---------------- */

  play(col: number): boolean { return this.session.play(col); }
  askBack(): void { this.session.askBack(); }
  answerBack(yes: boolean): void { this.session.answerBack(yes); }
  again(): void { this.session.again(); }
  rename(name: string): void { this.session.rename(name); }

  /** Ends the game for both players, or tidies up one that has ended. */
  leave(): void {
    if (!this.ended) this.session.leave();
    const kept = this.ended === 'elsewhere';
    this.stopWork?.();
    if (!kept) forget();
  }
}
