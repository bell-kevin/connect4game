/**
 * The rules of the game, with no browser code in them.
 *
 * Cells are numbered from the bottom left: cell = row * 7 + column, and row 0
 * is the bottom row, where the first disc in a column lands.
 */
export const COLS = 7;
export const ROWS = 6;
export const CELLS = COLS * ROWS;

export type Player = 1 | 2;
export type Cell = 0 | Player;

export interface GameState {
  readonly board: readonly Cell[];
  /** Whose turn it is. Once the game is over, it stays with whoever moved last. */
  readonly toMove: Player;
  /** The winner, or null while the game is on and after a draw. */
  readonly winner: Player | null;
  /** Every cell in every line of four or more that the last disc completed. */
  readonly line: readonly number[];
  readonly over: boolean;
  readonly count: number;
}

export const other = (p: Player): Player => (p === 1 ? 2 : 1);
export const cellAt = (col: number, row: number): number => row * COLS + col;
export const colOf = (cell: number): number => cell % COLS;
export const rowOf = (cell: number): number => Math.floor(cell / COLS);

export function newGame(starter: Player = 1): GameState {
  return { board: new Array<Cell>(CELLS).fill(0), toMove: starter, winner: null, line: [], over: false, count: 0 };
}

/** The row a disc dropped in this column would land on, or -1 when it is full. */
export function landingRow(board: readonly Cell[], col: number): number {
  for (let row = 0; row < ROWS; row++) if (board[cellAt(col, row)] === 0) return row;
  return -1;
}

export function openColumns(board: readonly Cell[]): number[] {
  const open: number[] = [];
  for (let col = 0; col < COLS; col++) if (board[cellAt(col, ROWS - 1)] === 0) open.push(col);
  return open;
}

const DIRECTIONS = [
  [1, 0], // across
  [0, 1], // up
  [1, 1], // diagonal, rising to the right
  [1, -1], // diagonal, falling to the right
] as const;

/** All cells in lines of four or more through `cell`, sorted. Empty if there are none. */
export function lineThrough(board: readonly Cell[], cell: number): number[] {
  const player = board[cell];
  if (player === 0) return [];
  const found = new Set<number>();
  for (const [dc, dr] of DIRECTIONS) {
    const run = [cell];
    for (const side of [1, -1]) {
      let col = colOf(cell) + dc * side;
      let row = rowOf(cell) + dr * side;
      while (col >= 0 && col < COLS && row >= 0 && row < ROWS && board[cellAt(col, row)] === player) {
        run.push(cellAt(col, row));
        col += dc * side;
        row += dr * side;
      }
    }
    if (run.length >= 4) for (const c of run) found.add(c);
  }
  return [...found].sort((a, b) => a - b);
}

/** Drops a disc for the player whose turn it is. Throws if that isn't allowed. */
export function drop(state: GameState, col: number): GameState {
  if (state.over) throw new Error('The game is over');
  if (!Number.isInteger(col) || col < 0 || col >= COLS) throw new Error(`No column ${col}`);
  const row = landingRow(state.board, col);
  if (row < 0) throw new Error(`Column ${col + 1} is full`);
  const board = state.board.slice();
  const cell = cellAt(col, row);
  board[cell] = state.toMove;
  const line = lineThrough(board, cell);
  const count = state.count + 1;
  const won = line.length > 0;
  const over = won || count === CELLS;
  return {
    board,
    toMove: over ? state.toMove : other(state.toMove),
    winner: won ? state.toMove : null,
    line,
    over,
    count,
  };
}

/** states[i] is the game after the first i discs. Stops at the first drop that isn't allowed. */
export function replay(moves: readonly number[], starter: Player): GameState[] {
  const states = [newGame(starter)];
  for (const col of moves) {
    try {
      states.push(drop(states[states.length - 1], col));
    } catch {
      break;
    }
  }
  return states;
}

/** The cell filled by move number `i` (counting from 0). */
export function cellOfMove(moves: readonly number[], i: number): number {
  let row = 0;
  for (let j = 0; j < i; j++) if (moves[j] === moves[i]) row++;
  return cellAt(moves[i], row);
}
