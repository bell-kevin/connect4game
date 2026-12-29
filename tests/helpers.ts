import { replay } from '../src/engine/rules.ts';
import type { GameState, Player } from '../src/engine/rules.ts';

/** '4455' means: column 4, column 4, column 5, column 5. */
export const cols = (text: string): number[] => [...text].map((c) => Number(c) - 1);

export function after(text: string, starter: Player = 1): GameState {
  const moves = cols(text);
  const states = replay(moves, starter);
  if (states.length !== moves.length + 1) throw new Error(`${text} has a move that isn't allowed`);
  return states[moves.length];
}

/** A full board with no four in a row. */
export const DRAW = '557711322411616641762543265354737224356734';

/** The same sequence of "random" numbers every time. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
