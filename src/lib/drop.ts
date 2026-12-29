import { ROWS } from '../engine/rules.ts';

/** Sizes of the drawn board, in its own units: one square is 100 wide and high. */
export const CELL = 100;
export const SIDE = 22;
export const RACK_TOP = 106;
export const RACK_PAD = 18;
export const RACK_BOTTOM = RACK_TOP + ROWS * CELL + 2 * RACK_PAD;
export const WIDTH = 7 * CELL + 2 * SIDE;
export const HEIGHT = RACK_BOTTOM + 30;
/** Where a disc waits above the board before it's let go. */
export const HAND_Y = 50;

export const xOf = (col: number): number => SIDE + col * CELL + CELL / 2;
export const yOf = (row: number): number => RACK_TOP + RACK_PAD + (ROWS - 1 - row) * CELL + CELL / 2;

const FULL_FALL = yOf(0) - HAND_Y;
const FULL_MS = 430;

/** How long a disc falls before it first touches down: longer the further it has to go. */
export function fallMs(row: number): number {
  return Math.round(FULL_MS * Math.sqrt((yOf(row) - HAND_Y) / FULL_FALL));
}

/** Speeds up like something falling, and slows down like something thrown up. */
const FALL = 'cubic-bezier(0.33, 0, 0.67, 0.33)';
const RISE = 'cubic-bezier(0.33, 0.67, 0.67, 1)';

/** The fall and two small bounces, as keyframes for one disc. */
export function dropKeyframes(row: number): { frames: Keyframe[]; duration: number } {
  const distance = yOf(row) - HAND_Y;
  const first = fallMs(row);
  const high = Math.min(30, distance * 0.06);
  const low = high * 0.2;
  const hop = (h: number) => 2 * FULL_MS * Math.sqrt(h / FULL_FALL);
  const times = [0, first, hop(high) / 2, hop(high) / 2, hop(low) / 2, hop(low) / 2];
  const duration = times.reduce((a, b) => a + b, 0);
  const heights = [distance, 0, high, 0, low, 0];
  let t = 0;
  const frames = heights.map((h, i): Keyframe => {
    t += times[i];
    return {
      transform: `translateY(${-h}px)`,
      offset: Math.min(1, t / duration),
      easing: i === 1 || i === 3 ? RISE : FALL,
    };
  });
  frames[frames.length - 1].offset = 1;
  return { frames, duration };
}
