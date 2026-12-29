import type { Level } from '../engine/ai.ts';
import { replay } from '../engine/rules.ts';
import type { Player } from '../engine/rules.ts';
import { FIRST_MATCH, MAX_PAST, cleanName } from './match.ts';
import type { Match, Mode, PastGame, Score } from './match.ts';

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  sound: boolean;
  vibration: boolean;
  theme: Theme;
}

export const FIRST_SETTINGS: Settings = { sound: true, vibration: true, theme: 'system' };

export const SAVE_KEY = 'connect4:v1';

export interface Saved {
  settings: Settings;
  match: Match;
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const whole = (v: unknown, min: number, max: number, or: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : or;
const player = (v: unknown, or: Player): Player => (v === 1 || v === 2 ? v : or);
const mode = (v: unknown): Mode => (v === 'computer' ? 'computer' : 'two');
const level = (v: unknown): Level => whole(v, 1, 4, FIRST_MATCH.level) as Level;

function names(v: unknown): [string, string] {
  const at = (i: number) => (Array.isArray(v) && typeof v[i] === 'string' ? cleanName(v[i]) : '');
  return [at(0), at(1)];
}

function score(v: unknown): Score {
  return Array.isArray(v) ? [whole(v[0], 0, 1e6, 0), whole(v[1], 0, 1e6, 0)] : [0, 0];
}

/** Keeps the discs up to the first one that isn't allowed. */
function moves(v: unknown, starter: Player): number[] {
  const all = Array.isArray(v) ? (v as number[]) : [];
  return all.slice(0, replay(all, starter).length - 1);
}

function pastGame(v: unknown): PastGame | null {
  if (!isObject(v)) return null;
  const starter = player(v.starter, 1);
  const played = moves(v.moves, starter);
  const end = replay(played, starter)[played.length];
  if (!end.over) return null;
  return {
    at: whole(v.at, 0, 8.64e15, 0),
    ...(v.mode === 'online' ? { mode: 'online', you: player(v.you, 1) } : { mode: mode(v.mode) }),
    level: level(v.level),
    names: names(v.names),
    starter,
    moves: played,
    winner: end.winner,
  };
}

/** Turns whatever was stored into a match that's safe to play on. */
export function readSaved(data: unknown): Saved {
  const root = isObject(data) ? data : {};
  const s = isObject(root.settings) ? root.settings : {};
  const settings: Settings = {
    sound: typeof s.sound === 'boolean' ? s.sound : FIRST_SETTINGS.sound,
    vibration: typeof s.vibration === 'boolean' ? s.vibration : FIRST_SETTINGS.vibration,
    theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system',
  };
  const m = isObject(root.match) ? root.match : {};
  const starter = player(m.starter, 1);
  const played = moves(m.moves, starter);
  const scores = isObject(m.score) ? m.score : {};
  return {
    settings,
    match: {
      mode: mode(m.mode),
      level: level(m.level),
      names: names(m.names),
      starter,
      moves: played,
      position: whole(m.position, 0, played.length, played.length),
      endedAt: whole(m.endedAt, 0, 8.64e15, 0),
      score: { two: score(scores.two), computer: score(scores.computer) },
      past: (Array.isArray(m.past) ? m.past : []).map(pastGame).filter((g) => g !== null).slice(0, MAX_PAST),
      counts: m.counts !== false,
      game: whole(m.game, 1, 1e9, 1),
    },
  };
}
