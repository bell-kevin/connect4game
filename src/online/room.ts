/**
 * An online game, as plain data. Both players' phones keep a full copy of it.
 *
 * Only one phone may change the game at any moment (the one whose turn it is),
 * so two copies can never disagree: one of them is simply further along. Each
 * phone sends its whole copy, and whoever is behind takes the other's. That's
 * why a lost message, a locked phone or a closed page never harms the game.
 *
 * No browser code and no network code here, so it's all tested directly.
 */
import { landingRow, other, replay } from '../engine/rules.ts';
import type { GameState, Player } from '../engine/rules.ts';
import { cleanName } from '../lib/match.ts';
import type { PastGame, Score } from '../lib/match.ts';

/** Goes up when an older copy of the page couldn't play with a newer one. */
export const PROTOCOL = 1;

/** Red hosts the game and yellow joins it. */
export const HOST: Player = 1;
export const GUEST: Player = 2;

export interface Table {
  /** Counts from 1. Red starts the odd games and yellow the even ones. */
  readonly game: number;
  /** How many discs have been taken back in this game. */
  readonly takebacks: number;
  readonly moves: readonly number[];
  /** Games won before this one: red's, then yellow's. */
  readonly score: Score;
}

export const FIRST_TABLE: Table = { game: 1, takebacks: 0, moves: [], score: [0, 0] };

export const starterOf = (game: number): Player => (game % 2 === 1 ? 1 : 2);
export const stateOf = (t: Table): GameState => replay(t.moves, starterOf(t.game))[t.moves.length];
/** Names one exact moment of the game. */
export const momentOf = (t: Table): string => `${t.game}.${t.takebacks}.${t.moves.length}`;

/** Above 0 when `a` is further along than `b`, below 0 when it's behind. */
export const compare = (a: Table, b: Table): number =>
  a.game - b.game || a.takebacks - b.takebacks || a.moves.length - b.moves.length;

/** Drops a disc for the player whose turn it is, or returns null if that isn't allowed. */
export function dropIn(t: Table, col: number): Table | null {
  const state = stateOf(t);
  if (state.over || !Number.isInteger(col) || col < 0 || col > 6 || landingRow(state.board, col) < 0) return null;
  return { ...t, moves: [...t.moves, col] };
}

/** Who dropped the last disc, or null when the board is empty. */
export const lastMover = (t: Table): Player | null =>
  t.moves.length === 0 ? null : t.moves.length % 2 === 1 ? starterOf(t.game) : other(starterOf(t.game));

/** The last disc can be taken back while the game is on. */
export const canTakeBack = (t: Table): boolean => t.moves.length > 0 && !stateOf(t).over;
export const takeBack = (t: Table): Table => ({ ...t, takebacks: t.takebacks + 1, moves: t.moves.slice(0, -1) });

/** The score with the game on the board counted, once it's over. */
export function scoreOf(t: Table): Score {
  const { winner } = stateOf(t);
  return winner === null ? t.score : winner === 1 ? [t.score[0] + 1, t.score[1]] : [t.score[0], t.score[1] + 1];
}

export const nextGame = (t: Table): Table => ({ game: t.game + 1, takebacks: 0, moves: [], score: scoreOf(t) });

/* ---------------- what the phones send each other ---------------- */

export interface Sync {
  t: 'sync';
  v: number;
  /** Goes up with every message. The two ways to the other phone aren't equally fast, so an old one can come late. */
  n: number;
  /** The joining phone says which one it is, so it gets its own seat back after a drop. */
  token?: string;
  name: string;
  /** False while the page is in the background or the phone is locked. */
  here: boolean;
  table: Table;
  /** The moment of the game at which this player asked to take their last disc back. */
  ask: string | null;
  /** The moment at which this player said no to that. */
  no: string | null;
  /** The number of the finished game after which this player wants another one. */
  again: number;
  /** Please answer at once. */
  ping?: boolean;
  /** Take the seat of a player who isn't here. */
  take?: boolean;
}

/** Why a link was closed on purpose. */
export type ByeReason = 'left' | 'full' | 'taken' | 'version';
export interface Bye {
  t: 'bye';
  why: ByeReason;
  /** For 'full' and 'taken': who has the seat. */
  name?: string;
}

export type Message = Sync | Bye;

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const whole = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Reads a table from another phone or from storage, or returns null when it can't be right. */
export function readTable(v: unknown): Table | null {
  if (!isObject(v) || !whole(v.game, 1, 1e6) || !whole(v.takebacks, 0, 1e6)) return null;
  const { moves, score } = v;
  if (!Array.isArray(moves) || moves.length > 42 || !Array.isArray(score) || score.length !== 2) return null;
  if (!whole(score[0], 0, 1e6) || !whole(score[1], 0, 1e6) || score[0] + score[1] >= v.game) return null;
  if (replay(moves as number[], starterOf(v.game)).length !== moves.length + 1) return null;
  return { game: v.game, takebacks: v.takebacks, moves: [...(moves as number[])], score: [score[0], score[1]] };
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const REASONS: readonly ByeReason[] = ['left', 'full', 'taken', 'version'];

/** Reads a message from the other phone, or returns null when it isn't one. */
export function readMessage(raw: unknown): Message | null {
  if (!isObject(raw)) return null;
  if (raw.t === 'bye') {
    const why = REASONS.find((r) => r === raw.why);
    return why ? { t: 'bye', why, name: cleanName(text(raw.name, 200)) } : null;
  }
  if (raw.t !== 'sync' || typeof raw.v !== 'number') return null;
  // Another version may send anything else in here, but it's still good to know who's calling.
  const table = readTable(raw.table) ?? (raw.v === PROTOCOL ? null : FIRST_TABLE);
  if (!table) return null;
  return {
    t: 'sync',
    v: raw.v,
    n: typeof raw.n === 'number' && Number.isFinite(raw.n) ? raw.n : 0,
    token: text(raw.token, 64) || undefined,
    name: cleanName(text(raw.name, 200)),
    here: raw.here !== false,
    table,
    ask: text(raw.ask, 40) || null,
    no: text(raw.no, 40) || null,
    again: whole(raw.again, 0, 1e6) ? raw.again : 0,
    ping: raw.ping === true,
    take: raw.take === true,
  };
}

/* ---------------- codes and links ---------------- */

/** Letters and digits that can't be mistaken for each other when read aloud or typed. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint32Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Upper-cases a typed code and drops anything that can't be in one, like spaces and dashes. */
export const normalizeCode = (typed: string): string =>
  [...typed.toUpperCase()].filter((c) => CODE_ALPHABET.includes(c)).join('').slice(0, CODE_LENGTH);

/** The code in two halves, which are easier to read out and to type. */
export const spacedCode = (code: string): string => `${code.slice(0, 4)} ${code.slice(4)}`;

export const isCode = (code: string): boolean => code.length === CODE_LENGTH && normalizeCode(code) === code;

export function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The address that opens straight into the game. */
export function joinLink(code: string, here: string): string {
  const url = new URL(here);
  url.search = `?join=${code}`;
  url.hash = '';
  return url.toString();
}

/** The code in an address someone opened, or null. */
export function codeInLink(here: string): string | null {
  const code = normalizeCode(new URL(here).searchParams.get('join') ?? '');
  return isCode(code) ? code : null;
}

/* ---------------- the copy kept on this phone ---------------- */

export interface Room {
  code: string;
  me: Player;
  /** This phone's own secret, which gets it its seat back. */
  token: string;
  /** For the host: the secret of the phone in the other seat, once someone has joined. */
  guest: string | null;
  /** The two players' names: red's, then yellow's. Empty when they haven't given one. */
  names: readonly [string, string];
  table: Table;
  /** True once the two phones have been in touch. */
  met: boolean;
  ask: string | null;
  no: string | null;
  again: number;
  /** The last game that has been put in Past games. */
  filed: number;
  /** True when the two last played over the backup, so it's worth starting right away. */
  backup: boolean;
  /** When this phone last had the game open. */
  at: number;
}

export function newRoom(code: string, me: Player, name: string, now: number): Room {
  const names: [string, string] = me === 1 ? [cleanName(name), ''] : ['', cleanName(name)];
  return { code, me, token: newToken(), guest: null, names, table: FIRST_TABLE, met: false, ask: null, no: null, again: 0, filed: 0, backup: false, at: now };
}

/** An online game stays on offer for this long after it was last open here. */
export const KEEP_ROOM_MS = 7 * 24 * 60 * 60 * 1000;
/** After a shorter break than this, the page goes straight back into it. */
export const STRAIGHT_BACK_MS = 30 * 60 * 1000;

export function readRoom(v: unknown, now: number): Room | null {
  if (!isObject(v) || typeof v.code !== 'string' || !isCode(v.code) || (v.me !== 1 && v.me !== 2)) return null;
  const table = readTable(v.table);
  const at = whole(v.at, 0, 8.64e15) ? v.at : 0;
  if (!table || typeof v.token !== 'string' || v.token.length < 8 || Math.abs(now - at) > KEEP_ROOM_MS) return null;
  const names = Array.isArray(v.names) ? v.names : [];
  return {
    code: v.code,
    me: v.me,
    token: v.token.slice(0, 64),
    guest: text(v.guest, 64) || null,
    names: [cleanName(text(names[0], 200)), cleanName(text(names[1], 200))],
    table,
    met: v.met === true,
    ask: text(v.ask, 40) || null,
    no: text(v.no, 40) || null,
    again: whole(v.again, 0, 1e6) ? v.again : 0,
    filed: whole(v.filed, 0, 1e6) ? v.filed : 0,
    backup: v.backup === true,
    at,
  };
}

/** The finished game on the board, as it's kept in Past games. */
export function pastGameOf(room: Room, now: number): PastGame | null {
  const state = stateOf(room.table);
  if (!state.over) return null;
  return {
    at: now, mode: 'online', level: 2, names: room.names, you: room.me,
    starter: starterOf(room.table.game), moves: room.table.moves, winner: state.winner,
  };
}
