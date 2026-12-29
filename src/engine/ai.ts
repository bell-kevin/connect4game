/**
 * The computer player: a negamax search with alpha-beta cuts, iterative
 * deepening and a table of positions it has already looked at.
 *
 * Each side's discs are kept as bits, seven to a column with one spare bit on
 * top, so lines of four and winning squares can be found for the whole board
 * at once with a few shifts. That idea is an old one for this game; Pascal
 * Pons explains it well at blog.gamesolver.org. JavaScript shifts work on 32
 * bits, so a board is split in two: `lo` holds the four columns on the left
 * (28 bits) and `hi` the three on the right (21 bits).
 */
import { CELLS, COLS, ROWS, cellAt, openColumns } from './rules.ts';
import type { Cell, Player } from './rules.ts';

export type Level = 1 | 2 | 3 | 4;

export const LEVELS: readonly { level: Level; name: string; about: string }[] = [
  { level: 1, name: 'Easy', about: 'Often misses your threats. Good for kids.' },
  { level: 2, name: 'Medium', about: 'Blocks you, but falls for a good trap.' },
  { level: 3, name: 'Hard', about: 'Plans several turns ahead.' },
  { level: 4, name: 'Expert', about: 'Thinks as far ahead as it can in a second.' },
];

const COLUMN = (1 << ROWS) - 1;
const BOTTOM_LO = 1 | (1 << 7) | (1 << 14) | (1 << 21);
const BOTTOM_HI = 1 | (1 << 7) | (1 << 14);
const BOARD_LO = BOTTOM_LO * COLUMN;
const BOARD_HI = BOTTOM_HI * COLUMN;
// Rows 1, 3 and 5 (counting from 1) tend to fall to whoever moved first.
const ODD_ROWS_LO = BOTTOM_LO * 0b010101;
const ODD_ROWS_HI = BOTTOM_HI * 0b010101;

/** Middle columns first: they take part in the most lines. */
const ORDER = [3, 2, 4, 1, 5, 0, 6];

/** A win made by disc number n of the game is worth WIN - n, so faster wins score higher. */
const WIN = 1000;
const SURE = 900;

function bits(n: number): number {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

// Results of the last call to findSpots.
let spotsLo = 0;
let spotsHi = 0;

/** Finds the squares, empty or not, that would complete a line of four for these discs. */
function findSpots(lo: number, hi: number): void {
  // Three on top of each other.
  let rLo = (lo << 1) & (lo << 2) & (lo << 3);
  let rHi = (hi << 1) & (hi << 2) & (hi << 3);
  // Across (7 bits apart) and along the two diagonals (6 and 8 bits apart).
  for (let d = 6; d <= 8; d++) {
    const d2 = 2 * d;
    const d3 = 3 * d;
    const up1Lo = lo << d;
    const up1Hi = (hi << d) | (lo >>> (28 - d));
    const up3Lo = lo << d3;
    const up3Hi = (hi << d3) | (lo >>> (28 - d3));
    const dn1Lo = (lo >>> d) | (hi << (28 - d));
    const dn1Hi = hi >>> d;
    const dn3Lo = (lo >>> d3) | (hi << (28 - d3));
    const dn3Hi = hi >>> d3;
    const pairUpLo = up1Lo & (lo << d2);
    const pairUpHi = up1Hi & ((hi << d2) | (lo >>> (28 - d2)));
    const pairDnLo = dn1Lo & ((lo >>> d2) | (hi << (28 - d2)));
    const pairDnHi = dn1Hi & (hi >>> d2);
    rLo |= (pairUpLo & (up3Lo | dn1Lo)) | (pairDnLo & (up1Lo | dn3Lo));
    rHi |= (pairUpHi & (up3Hi | dn1Hi)) | (pairDnHi & (up1Hi | dn3Hi));
  }
  spotsLo = rLo & BOARD_LO;
  spotsHi = rHi & BOARD_HI;
}

const TABLE_BITS = 19;
const TABLE_SIZE = 1 << TABLE_BITS;
const EXACT = 0;
const AT_LEAST = 1;
const AT_MOST = 2;

class OutOfTime extends Error {}

class Search {
  private readonly keyLo = new Int32Array(TABLE_SIZE);
  private readonly keyHi = new Int32Array(TABLE_SIZE);
  /** value + 1024 (11 bits), kind (2 bits), depth (6 bits), best column (3 bits) */
  private readonly entry = new Int32Array(TABLE_SIZE);
  deadline = Infinity;
  private nodes = 0;

  /** The value of a position for the side to move. `p` is that side's discs, `m` everyone's. */
  value(
    pLo: number, pHi: number, mLo: number, mHi: number,
    count: number, depth: number, alpha: number, beta: number,
  ): number {
    if ((++this.nodes & 2047) === 0 && performance.now() > this.deadline) throw new OutOfTime();
    if (count === CELLS) return 0;

    // Adding a bit at the bottom of each column carries up to its first empty square.
    let openLo = (mLo + BOTTOM_LO) & BOARD_LO;
    let openHi = (mHi + BOTTOM_HI) & BOARD_HI;
    findSpots(pLo, pHi);
    const mineLo = spotsLo & ~mLo;
    const mineHi = spotsHi & ~mHi;
    if ((mineLo & openLo) | (mineHi & openHi)) return WIN - (count + 1);

    findSpots(pLo ^ mLo, pHi ^ mHi);
    const theirsLo = spotsLo & ~mLo;
    const theirsHi = spotsHi & ~mHi;
    const mustLo = theirsLo & openLo;
    const mustHi = theirsHi & openHi;
    if (mustLo | mustHi) {
      if (bits(mustLo) + bits(mustHi) > 1) return -(WIN - (count + 2));
      openLo = mustLo;
      openHi = mustHi;
    }
    // Never play right below a square that would win for them.
    openLo &= ~(theirsLo >>> 1);
    openHi &= ~(theirsHi >>> 1);
    if (!(openLo | openHi)) return -(WIN - (count + 2));

    if (depth <= 0) return this.judge(pLo, pHi, mLo, mHi, count, mineLo, mineHi, theirsLo, theirsHi);

    // Neither side can win on the next two discs, which limits the score both ways.
    const most = WIN - (count + 3);
    if (beta > most) { beta = most; if (alpha >= beta) return beta; }
    const least = -(WIN - (count + 4));
    if (alpha < least) { alpha = least; if (alpha >= beta) return alpha; }

    const kLo = pLo + mLo;
    const kHi = pHi + mHi;
    const slot = (Math.imul(kLo ^ Math.imul(kHi, 0x9e3779b1), 0x85ebca6b) >>> (32 - TABLE_BITS));
    let first = -1;
    if (this.keyLo[slot] === kLo && this.keyHi[slot] === kHi) {
      const e = this.entry[slot];
      const v = (e & 2047) - 1024;
      const kind = (e >>> 11) & 3;
      first = (e >>> 19) & 7;
      if (((e >>> 13) & 63) >= depth || v > SURE || v < -SURE) {
        if (kind === EXACT) return v;
        if (kind === AT_LEAST && v >= beta) return v;
        if (kind === AT_MOST && v <= alpha) return v;
      }
    }

    // Best guess first: the table's move, then moves that make the most threats.
    const cols: number[] = [];
    const worth: number[] = [];
    for (const col of ORDER) {
      const bLo = col < 4 ? openLo & (COLUMN << (7 * col)) : 0;
      const bHi = col < 4 ? 0 : openHi & (COLUMN << (7 * (col - 4)));
      if (!(bLo | bHi)) continue;
      let w = 100;
      if (col !== first) {
        findSpots(pLo | bLo, pHi | bHi);
        w = bits(spotsLo & ~mLo) + bits(spotsHi & ~mHi);
      }
      let i = cols.length;
      while (i > 0 && worth[i - 1] < w) { cols[i] = cols[i - 1]; worth[i] = worth[i - 1]; i--; }
      cols[i] = col;
      worth[i] = w;
    }

    const floor = alpha;
    let best = -Infinity;
    let bestCol = cols[0];
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      const bLo = col < 4 ? openLo & (COLUMN << (7 * col)) : 0;
      const bHi = col < 4 ? 0 : openHi & (COLUMN << (7 * (col - 4)));
      const nLo = mLo | bLo;
      const nHi = mHi | bHi;
      const oLo = pLo ^ mLo;
      const oHi = pHi ^ mHi;
      let v: number;
      if (i === 0) v = -this.value(oLo, oHi, nLo, nHi, count + 1, depth - 1, -beta, -alpha);
      else {
        // Later moves only have to be shown to be no better; look again if one is.
        v = -this.value(oLo, oHi, nLo, nHi, count + 1, depth - 1, -alpha - 1, -alpha);
        if (v > alpha && v < beta) v = -this.value(oLo, oHi, nLo, nHi, count + 1, depth - 1, -beta, -alpha);
      }
      if (v > best) { best = v; bestCol = col; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }

    const kind = best >= beta ? AT_LEAST : best <= floor ? AT_MOST : EXACT;
    this.keyLo[slot] = kLo;
    this.keyHi[slot] = kHi;
    this.entry[slot] = (best + 1024) | (kind << 11) | (Math.min(depth, 63) << 13) | (bestCol << 19);
    return best;
  }

  /** A guess at who stands better when the search stops short of the end. */
  private judge(
    pLo: number, pHi: number, mLo: number, mHi: number, count: number,
    mineLo: number, mineHi: number, theirsLo: number, theirsHi: number,
  ): number {
    const oddMine = bits(mineLo & ODD_ROWS_LO) + bits(mineHi & ODD_ROWS_HI);
    const oddTheirs = bits(theirsLo & ODD_ROWS_LO) + bits(theirsHi & ODD_ROWS_HI);
    const allMine = bits(mineLo) + bits(mineHi);
    const allTheirs = bits(theirsLo) + bits(theirsHi);
    // Whoever moved first wants threats on odd rows, the other side on even rows.
    const movedFirst = count % 2 === 0;
    const goodMine = movedFirst ? oddMine : allMine - oddMine;
    const goodTheirs = movedFirst ? allTheirs - oddTheirs : oddTheirs;
    const oLo = pLo ^ mLo;
    const oHi = pHi ^ mHi;
    const middle = COLUMN << 21;
    const beside = COLUMN << 14;
    const center =
      3 * (bits(pLo & middle) - bits(oLo & middle)) +
      bits(pLo & beside) + bits(pHi & COLUMN) - bits(oLo & beside) - bits(oHi & COLUMN);
    return 8 * (allMine - allTheirs) + 14 * (goodMine - goodTheirs) + center;
  }
}

let shared: Search | null = null;

export interface Choice {
  col: number;
  /** For the side to move: above 900 is a sure win, below -900 a sure loss. */
  value: number;
  /** How many discs ahead the search looked in full. */
  depth: number;
}

/**
 * Looks `maxDepth` discs ahead, or as far as `timeMs` allows, and scores every
 * open column. With `bestOnly` it looks further in the same time, but only the
 * best column's score is exact: the others are "no better than this".
 */
export function scoreColumns(
  board: readonly Cell[], player: Player, maxDepth: number, timeMs = Infinity, bestOnly = false,
): { scores: Map<number, number>; depth: number } {
  let pLo = 0, pHi = 0, mLo = 0, mHi = 0, count = 0;
  for (let col = 0; col < COLS; col++) {
    for (let row = 0; row < ROWS; row++) {
      const cell = board[cellAt(col, row)];
      if (cell === 0) continue;
      const bit = 1 << (7 * (col < 4 ? col : col - 4) + row);
      count++;
      if (col < 4) { mLo |= bit; if (cell === player) pLo |= bit; } else { mHi |= bit; if (cell === player) pHi |= bit; }
    }
  }
  shared ??= new Search();
  const search = shared;
  const left = CELLS - count;
  let order = ORDER.filter((c) => board[cellAt(c, ROWS - 1)] === 0);
  let scores = new Map<number, number>();
  let reached = 0;

  const look = (col: number, depth: number, alpha: number, beta: number): number => {
    const isLo = col < 4;
    const at = 7 * (isLo ? col : col - 4);
    const bLo = isLo ? (mLo + (1 << at)) & (COLUMN << at) : 0;
    const bHi = isLo ? 0 : (mHi + (1 << at)) & (COLUMN << at);
    findSpots(pLo, pHi);
    if ((spotsLo & bLo) | (spotsHi & bHi)) return WIN - (count + 1);
    return -search.value(pLo ^ mLo, pHi ^ mHi, mLo | bLo, mHi | bHi, count + 1, depth - 1, -beta, -alpha);
  };

  const start = performance.now();
  for (let depth = 1; depth <= Math.min(maxDepth, left); depth++) {
    // The first look is never cut short, so there is always an answer.
    search.deadline = depth === 1 ? Infinity : start + timeMs;
    try {
      const now = new Map<number, number>();
      let best = -WIN;
      for (const col of order) {
        let v = bestOnly && best > -WIN ? look(col, depth, best, best + 1) : look(col, depth, -WIN, WIN);
        if (bestOnly && best > -WIN) {
          if (v > best) v = look(col, depth, best, WIN);
          // Only known to be no better than the best so far, so it must not tie with it.
          else v = Math.min(v, best - 0.5);
        }
        best = Math.max(best, v);
        now.set(col, v);
      }
      scores = now;
      reached = depth;
    } catch (e) {
      if (e instanceof OutOfTime) break;
      throw e;
    }
    order = [...order].sort((a, b) => scores.get(b)! - scores.get(a)!);
    const top = scores.get(order[0])!;
    // Settled: a sure win, or every other column loses for sure.
    if (top > SURE || top < -SURE || (order.length > 1 && scores.get(order[1])! < -SURE)) break;
    if (performance.now() - start > timeMs / 2) break;
  }
  return { scores, depth: reached };
}

const DEPTH: Record<Level, number> = { 1: 1, 2: 3, 3: 9, 4: CELLS };
const NOISE: Record<Level, number> = { 1: 40, 2: 14, 3: 3, 4: 0 };

export interface Options {
  level: Level;
  timeMs?: number;
  /** Returns a number from 0 up to 1, like Math.random. */
  random?: () => number;
}

export function chooseMove(board: readonly Cell[], player: Player, options: Options): Choice {
  const { level, timeMs = 1000, random = Math.random } = options;
  const open = openColumns(board);
  if (open.length === 0) throw new Error('No column is open');
  if (open.length === 1) return { col: open[0], value: 0, depth: 0 };
  // The middle is the only first move that wins with best play, further ahead than a second can show.
  if (level >= 3 && board.every((cell) => cell === 0)) return { col: 3, value: 0, depth: 0 };
  const { scores, depth } = scoreColumns(board, player, DEPTH[level], timeMs, level === 4);

  // Easy takes a win when there is one, but only sees half of the other side's threats.
  const blind = level === 1 && random() < 0.5;
  let best: Choice | null = null;
  for (const col of ORDER) {
    const v = scores.get(col);
    if (v === undefined) continue;
    const seen = blind && v < -SURE ? 0 : v;
    const value = seen + (random() - 0.5) * 2 * NOISE[level];
    if (!best || value > best.value) best = { col, value, depth };
  }
  return best!;
}
