import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseMove, scoreColumns } from '../src/engine/ai.ts';
import type { Level } from '../src/engine/ai.ts';
import { drop, newGame, openColumns } from '../src/engine/rules.ts';
import type { GameState, Player } from '../src/engine/rules.ts';
import { after, dice } from './helpers.ts';

/** The true result with best play, by trying everything: 1 win, 0 draw, -1 loss for the side to move. */
function truth(s: GameState, seen = new Map<string, number>()): number {
  if (s.over) return s.winner === null ? 0 : -1;
  const key = s.board.join('');
  const known = seen.get(key);
  if (known !== undefined) return known;
  let best = -1;
  for (const col of openColumns(s.board)) {
    const next = drop(s, col);
    const v = next.over ? (next.winner === null ? 0 : 1) : -truth(next, seen);
    if (v > best) best = v;
    if (best === 1) break;
  }
  seen.set(key, best);
  return best;
}

function randomPosition(random: () => number, discs: number): GameState | null {
  let s = newGame(random() < 0.5 ? 1 : 2);
  while (s.count < discs) {
    const open = openColumns(s.board);
    s = drop(s, open[Math.floor(random() * open.length)]);
    if (s.over) return null;
  }
  return s;
}

test('late in the game its scores match trying every possible move', () => {
  const random = dice(1);
  let checked = 0;
  while (checked < 60) {
    const s = randomPosition(random, 28 + Math.floor(random() * 8));
    if (!s) continue;
    checked++;
    const { scores } = scoreColumns(s.board, s.toMove, 42);
    for (const [col, score] of scores) {
      const next = drop(s, col);
      const real = next.over ? (next.winner === null ? 0 : 1) : -truth(next);
      // Short of a sure result the search may stop early; then nothing better than a draw is claimed.
      const said = score > 900 ? 1 : score < -900 ? -1 : 0;
      if (said !== 0) assert.equal(said, real, `column ${col + 1} of ${s.board.join('')}`);
    }
    const { col } = chooseMove(s.board, s.toMove, { level: 4, timeMs: 5000 });
    const next = drop(s, col);
    const got = next.over ? (next.winner === null ? 0 : 1) : -truth(next);
    assert.equal(got, truth(s), `its move keeps the best result in ${s.board.join('')}`);
  }
});

test('Medium and up always take a win and always block one', () => {
  const random = dice(5);
  for (const level of [2, 3, 4] as Level[]) {
    for (let i = 0; i < 12; i++) {
      // Three across with one open end, then three up.
      assert.equal(chooseMove(after('112233').board, 1, { level, random, timeMs: 200 }).col, 3);
      assert.equal(chooseMove(after('11223').board, 2, { level, random, timeMs: 200 }).col, 3);
      assert.equal(chooseMove(after('717171').board, 1, { level, random, timeMs: 200 }).col, 6);
      assert.equal(chooseMove(after('71717').board, 2, { level, random, timeMs: 200 }).col, 6);
    }
  }
});

test('Easy takes a win, but often misses a threat', () => {
  const random = dice(9);
  let wins = 0;
  let blocks = 0;
  for (let i = 0; i < 200; i++) {
    if (chooseMove(after('717171').board, 1, { level: 1, random }).col === 6) wins++;
    if (chooseMove(after('71717').board, 2, { level: 1, random }).col === 6) blocks++;
  }
  assert.equal(wins, 200);
  assert.ok(blocks > 60 && blocks < 170, `blocked ${blocks} of 200`);
});

test('Expert sees the double threat on the bottom row and stops it', () => {
  // Red has two together in the middle: yellow has to answer on one side at once.
  const { col } = chooseMove(after('444354').board, 1, { level: 4, timeMs: 400 });
  assert.ok(openColumns(after('444354').board).includes(col));
  const reply = chooseMove(after('343').board, 2, { level: 4, timeMs: 400 }).col;
  const s = drop(after('343'), reply);
  const { scores } = scoreColumns(s.board, s.toMove, 8);
  assert.ok(Math.max(...scores.values()) < 900, 'red has no quick forced win left');
});

test('the levels get stronger, whoever starts', () => {
  const random = dice(3);
  const play = (one: Level, two: Level, starter: Player): number => {
    let s = newGame(starter);
    while (!s.over) {
      const { col } = chooseMove(s.board, s.toMove, { level: s.toMove === 1 ? one : two, random, timeMs: 12 });
      s = drop(s, col);
    }
    return s.winner === 1 ? 1 : s.winner === 2 ? 0 : 0.5;
  };
  for (const [strong, weak] of [[2, 1], [3, 2], [4, 3]] as [Level, Level][]) {
    let points = 0;
    for (let i = 0; i < 24; i++) points += play(strong, weak, i % 2 === 0 ? 1 : 2);
    assert.ok(points > 14, `level ${strong} got ${points} of 24 against level ${weak}`);
  }
});

test('it only ever picks a column with room', () => {
  const random = dice(11);
  for (let i = 0; i < 300; i++) {
    const s = randomPosition(random, Math.floor(random() * 41));
    if (!s) continue;
    const level = (1 + Math.floor(random() * 4)) as Level;
    assert.ok(openColumns(s.board).includes(chooseMove(s.board, s.toMove, { level, random, timeMs: 5 }).col));
  }
});
