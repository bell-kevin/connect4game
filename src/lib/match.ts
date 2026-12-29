import type { Level } from '../engine/ai.ts';
import { other, replay } from '../engine/rules.ts';
import type { GameState, Player } from '../engine/rules.ts';

export type Mode = 'two' | 'computer';

/** Against the computer, the person is always red (1) and the computer yellow (2). */
export const COMPUTER: Player = 2;

/** Games won by red, games won by yellow. */
export type Score = readonly [number, number];

export interface PastGame {
  /** When the last disc was dropped, in milliseconds since 1970. */
  at: number;
  mode: Mode | 'online';
  level: Level;
  names: readonly [string, string];
  /** In an online game, which color was played on this phone. */
  you?: Player;
  starter: Player;
  moves: readonly number[];
  winner: Player | null;
}

export interface Match {
  mode: Mode;
  level: Level;
  /** What the two players typed; an empty name shows as the disc's color. */
  names: readonly [string, string];
  starter: Player;
  /** Every disc dropped, including ones taken back that can be put back. */
  moves: readonly number[];
  /** How many of `moves` are on the board. */
  position: number;
  /** When the game on the board ended. */
  endedAt: number;
  /** Games finished before the one on the board, for each way of playing. */
  score: Readonly<Record<Mode, Score>>;
  past: readonly PastGame[];
  /** False when the score was set back to nothing after the game on the board had ended. */
  counts: boolean;
  /** Goes up by one for each new board, so discs of two games are never mixed up. */
  game: number;
}

export const MAX_NAME = 14;
export const MAX_PAST = 50;

export const FIRST_MATCH: Match = {
  mode: 'two',
  level: 2,
  names: ['', ''],
  starter: 1,
  moves: [],
  position: 0,
  endedAt: 0,
  score: { two: [0, 0], computer: [0, 0] },
  past: [],
  counts: true,
  game: 1,
};

export type Action =
  | { type: 'play'; col: number; at: number }
  | { type: 'undo' }
  | { type: 'redo' }
  /** The same players again; whoever went second goes first. */
  | { type: 'again' }
  | { type: 'start'; mode: Mode; level: Level; names: readonly [string, string]; starter: Player }
  | { type: 'names'; names: readonly [string, string] }
  | { type: 'resetScore' }
  | { type: 'clearPast' }
  /** A finished online game joins the ones played here. */
  | { type: 'file'; game: PastGame };

export const statesOf = (m: Pick<Match, 'moves' | 'starter'>): GameState[] => replay(m.moves, m.starter);

/** Where Undo goes back to, or null. Against the computer that is your own last turn. */
export function undoTarget(m: Match, states = statesOf(m)): number | null {
  if (m.mode === 'two') return m.position > 0 ? m.position - 1 : null;
  for (let p = m.position - 1; p >= 0; p--) if (states[p].toMove !== COMPUTER) return p;
  return null;
}

export function redoTarget(m: Match, states = statesOf(m)): number | null {
  const last = m.moves.length;
  if (m.position >= last) return null;
  if (m.mode === 'two') return m.position + 1;
  for (let p = m.position + 1; p < last; p++) if (states[p].toMove !== COMPUTER) return p;
  return last;
}

function addWin(score: Score, winner: Player | null): Score {
  if (winner === null) return score;
  return winner === 1 ? [score[0] + 1, score[1]] : [score[0], score[1] + 1];
}

/** The game on the board as a finished game, or null while it's still going. */
export function finished(m: Match): PastGame | null {
  const state = statesOf(m)[m.position];
  if (!state.over) return null;
  const { mode, level, names, starter, endedAt } = m;
  return { at: endedAt, mode, level, names, starter, moves: m.moves.slice(0, m.position), winner: state.winner };
}

/** The score to show: the finished games, plus the one on the board once it's over. */
export function shownScore(m: Match): Score {
  return m.counts ? addWin(m.score[m.mode], finished(m)?.winner ?? null) : m.score[m.mode];
}

/** All finished games, newest first, with the one on the board included once it's over. */
export function pastGames(m: Match): readonly PastGame[] {
  const now = finished(m);
  // An online game may have ended after the one still on the board here.
  return now ? [now, ...m.past].sort((a, b) => b.at - a.at).slice(0, MAX_PAST) : m.past;
}

/**
 * Counts the finished game on the board and clears it. The result is only
 * counted here, so taking back the last disc of a finished game also takes back
 * its win.
 */
function clearBoard(m: Match): Match {
  return {
    ...m,
    score: { ...m.score, [m.mode]: shownScore(m) },
    past: pastGames(m),
    moves: [],
    position: 0,
    endedAt: 0,
    counts: true,
    game: m.game + 1,
  };
}

export function reduce(m: Match, action: Action): Match {
  switch (action.type) {
    case 'play': {
      const moves = [...m.moves.slice(0, m.position), action.col];
      const states = replay(moves, m.starter);
      // A full column, or a game that's over: nothing happens.
      if (states.length !== moves.length + 1) return m;
      return { ...m, moves, position: moves.length, endedAt: states[moves.length].over ? action.at : 0, counts: true };
    }
    case 'undo': {
      const position = undoTarget(m);
      return position === null ? m : { ...m, position, counts: true };
    }
    case 'redo': {
      const position = redoTarget(m);
      return position === null ? m : { ...m, position };
    }
    case 'again':
      return { ...clearBoard(m), starter: other(m.starter) };
    case 'start': {
      const names: [string, string] = [cleanName(action.names[0]), cleanName(action.names[1])];
      return { ...clearBoard(m), mode: action.mode, level: action.level, names, starter: action.starter };
    }
    case 'names':
      return { ...m, names: [cleanName(action.names[0]), cleanName(action.names[1])] };
    case 'resetScore':
      return { ...m, score: { ...m.score, [m.mode]: [0, 0] }, counts: finished(m) === null };
    case 'clearPast':
      return { ...m, past: [] };
    case 'file':
      return { ...m, past: [action.game, ...m.past].slice(0, MAX_PAST) };
  }
}

export function cleanName(name: string): string {
  return [...name.replace(/\s+/g, ' ').trim()].slice(0, MAX_NAME).join('').trim();
}

/** Names to show: what was typed, the disc's color, or You and whoever you played. */
export function displayNames(m: Pick<PastGame, 'mode' | 'names' | 'you'>): [string, string] {
  if (m.mode === 'computer') return ['You', 'Computer'];
  if (m.mode === 'online') return m.you === 2 ? [m.names[0] || 'Your friend', 'You'] : ['You', m.names[1] || 'Your friend'];
  return [m.names[0] || 'Red', m.names[1] || 'Yellow'];
}
