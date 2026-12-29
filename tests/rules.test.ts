import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CELLS, COLS, ROWS, cellAt, cellOfMove, colOf, drop, landingRow, lineThrough, newGame, openColumns, replay, rowOf,
} from '../src/engine/rules.ts';
import type { Cell } from '../src/engine/rules.ts';
import { DRAW, after, cols, dice } from './helpers.ts';

test('discs stack up from the bottom and the players take turns', () => {
  const s = after('4435');
  assert.equal(s.board[cellAt(3, 0)], 1);
  assert.equal(s.board[cellAt(3, 1)], 2);
  assert.equal(s.board[cellAt(2, 0)], 1);
  assert.equal(s.board[cellAt(4, 0)], 2);
  assert.equal(s.toMove, 1);
  assert.equal(s.count, 4);
  assert.equal(s.over, false);
});

test('either player can start', () => {
  assert.equal(newGame(2).toMove, 2);
  assert.equal(after('4', 2).board[cellAt(3, 0)], 2);
});

test('every possible line of four wins, for both players: 24 across, 21 up, 24 diagonal', () => {
  const kinds = { across: 0, up: 0, diagonal: 0 };
  for (const [dc, dr, kind] of [[1, 0, 'across'], [0, 1, 'up'], [1, 1, 'diagonal'], [1, -1, 'diagonal']] as const) {
    for (let col = 0; col < COLS; col++) {
      for (let row = 0; row < ROWS; row++) {
        const endCol = col + 3 * dc;
        const endRow = row + 3 * dr;
        if (endCol >= COLS || endRow < 0 || endRow >= ROWS) continue;
        kinds[kind]++;
        const line = [0, 1, 2, 3].map((i) => cellAt(col + i * dc, row + i * dr));
        for (const player of [1, 2] as const) {
          const board = new Array<Cell>(CELLS).fill(0);
          for (const cell of line) board[cell] = player;
          // Whichever of the four lands last, the whole line is found.
          for (const cell of line) assert.deepEqual(lineThrough(board, cell), [...line].sort((a, b) => a - b));
          board[line[0]] = 0;
          assert.deepEqual(lineThrough(board, line[1]), []);
        }
      }
    }
  }
  assert.deepEqual(kinds, { across: 24, up: 21, diagonal: 24 });
});

test('a line does not wrap around the edge of the board', () => {
  const board = new Array<Cell>(CELLS).fill(0);
  for (const cell of [5, 6, 7, 8]) board[cell] = 1;
  assert.deepEqual(lineThrough(board, 6), []);
});

test('whole games won across, up and along both diagonals', () => {
  const games: [string, number[]][] = [
    ['1122334', [[0, 0], [1, 0], [2, 0], [3, 0]].map(([c, r]) => cellAt(c, r))],
    ['4545454', [[3, 0], [3, 1], [3, 2], [3, 3]].map(([c, r]) => cellAt(c, r))],
    ['12233434414', []],
    ['76655454474', []],
  ];
  for (const [text, line] of games) {
    const before = after(text.slice(0, -1));
    assert.equal(before.over, false, text);
    const s = after(text);
    assert.equal(s.over, true, text);
    assert.equal(s.winner, 1, text);
    assert.equal(s.toMove, 1, 'the turn stays with the winner');
    if (line.length > 0) assert.deepEqual(s.line, line);
    else assert.equal(new Set(s.line.map(rowOf)).size, 4, `${text} is a diagonal`);
  }
});

test('a disc that completes two lines at once shows both', () => {
  // Red holds columns 1-3 and 5-7 on the bottom row: column 4 makes seven in a row.
  const s = after('1122335566774');
  assert.equal(s.winner, 1);
  assert.deepEqual(s.line, [0, 1, 2, 3, 4, 5, 6]);
});

test('a full column takes no more discs', () => {
  const s = after('444444');
  assert.equal(landingRow(s.board, 3), -1);
  assert.deepEqual(openColumns(s.board), [0, 1, 2, 4, 5, 6]);
  assert.throws(() => drop(s, 3), /full/);
  assert.equal(s.count, 6);
});

test('a full board with no line is a draw', () => {
  const almost = after(DRAW.slice(0, -1));
  assert.equal(almost.over, false);
  const s = after(DRAW);
  assert.equal(s.count, CELLS);
  assert.equal(s.over, true);
  assert.equal(s.winner, null);
  assert.deepEqual(s.line, []);
  assert.deepEqual(openColumns(s.board), []);
});

test('a line made by the very last disc is a win, not a draw', () => {
  const random = dice(7);
  let found = 0;
  for (let n = 0; n < 200_000 && found < 3; n++) {
    let s = newGame();
    while (!s.over) {
      const open = openColumns(s.board);
      const safe = open.filter((c) => s.count === CELLS - 1 || !drop(s, c).over);
      if (safe.length === 0) break;
      s = drop(s, safe[Math.floor(random() * safe.length)]);
    }
    if (s.count === CELLS && s.winner !== null) {
      found++;
      assert.equal(s.winner, 2);
      assert.ok(s.line.length >= 4);
    }
  }
  assert.ok(found > 0, 'found at least one');
});

test('nothing can be dropped after the game is over, or outside the board', () => {
  assert.throws(() => drop(after('1122334'), 0), /over/);
  for (const col of [-1, 7, 1.5, NaN]) assert.throws(() => drop(newGame(), col));
});

test('replay stops at the first move that is not allowed', () => {
  assert.equal(replay(cols('4444441'), 1).length, 8);
  assert.equal(replay(cols('44444441'), 1).length, 7);
  assert.equal(replay(cols('11223345'), 1).length, 8);
});

test('cellOfMove finds where each disc of a game landed', () => {
  const moves = cols(DRAW);
  const seen = moves.map((_, i) => cellOfMove(moves, i));
  assert.equal(new Set(seen).size, CELLS);
  seen.forEach((cell, i) => assert.equal(colOf(cell), moves[i]));
});

test('earlier positions are never changed by later moves', () => {
  const s = newGame();
  drop(s, 3);
  assert.ok(s.board.every((c) => c === 0));
});
