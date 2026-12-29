import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_MATCH, MAX_PAST, cleanName, displayNames, pastGames, reduce, shownScore, statesOf } from '../src/lib/match.ts';
import type { Action, Match } from '../src/lib/match.ts';
import { readSaved } from '../src/lib/saved.ts';
import { DRAW, cols } from './helpers.ts';

const run = (m: Match, ...actions: Action[]): Match => actions.reduce(reduce, m);
const play = (m: Match, text: string, at = 1000): Match => run(m, ...cols(text).map((col): Action => ({ type: 'play', col, at })));
const now = (m: Match) => statesOf(m)[m.position];
const RED_WINS = '1122334';
const versusComputer: Action = { type: 'start', mode: 'computer', level: 1, names: ['', ''], starter: 1 };

test('a full column and a finished game ignore more discs', () => {
  const full = play(FIRST_MATCH, '444444');
  assert.equal(play(full, '4'), full);
  const won = play(FIRST_MATCH, RED_WINS);
  assert.equal(play(won, '7'), won);
});

test('undo and redo, and a new disc after undo replaces what was taken back', () => {
  let m = play(FIRST_MATCH, '445');
  m = run(m, { type: 'undo' }, { type: 'undo' });
  assert.equal(now(m).count, 1);
  m = run(m, { type: 'redo' });
  assert.equal(now(m).count, 2);
  m = play(m, '7');
  assert.deepEqual(m.moves, cols('447'));
  assert.equal(run(m, { type: 'redo' }), m);
  assert.equal(run(FIRST_MATCH, { type: 'undo' }), FIRST_MATCH);
});

test('a win counts once, and undoing the last disc takes it back', () => {
  let m = play(FIRST_MATCH, RED_WINS);
  assert.deepEqual(shownScore(m), [1, 0]);
  assert.equal(pastGames(m).length, 1);
  m = run(m, { type: 'undo' });
  assert.deepEqual(shownScore(m), [0, 0]);
  assert.equal(pastGames(m).length, 0);
  m = run(m, { type: 'redo' });
  assert.deepEqual(shownScore(m), [1, 0]);
  m = run(m, { type: 'again' });
  assert.deepEqual(shownScore(m), [1, 0]);
  assert.equal(now(m).count, 0);
  assert.equal(pastGames(m)[0].winner, 1);
  assert.equal(pastGames(m)[0].at, 1000);
});

test('the players take turns going first, whoever wins', () => {
  let m = play(FIRST_MATCH, RED_WINS);
  m = run(m, { type: 'again' });
  assert.equal(now(m).toMove, 2);
  m = run(play(m, RED_WINS), { type: 'again' });
  assert.deepEqual(shownScore(m), [1, 1]);
  assert.equal(now(m).toMove, 1);
});

test('a draw is kept as a past game and changes no score', () => {
  const m = run(play(FIRST_MATCH, DRAW), { type: 'again' });
  assert.deepEqual(shownScore(m), [0, 0]);
  assert.equal(pastGames(m)[0].winner, null);
});

test('starting over in the middle of a game counts nothing', () => {
  const m = run(play(FIRST_MATCH, '4455'), { type: 'start', mode: 'two', level: 2, names: [' Ann  Lee ', ''], starter: 2 });
  assert.deepEqual(shownScore(m), [0, 0]);
  assert.equal(pastGames(m).length, 0);
  assert.deepEqual(displayNames(m), ['Ann Lee', 'Yellow']);
  assert.equal(now(m).toMove, 2);
});

test('changing the names leaves the game and the score alone', () => {
  const m = play(run(play(FIRST_MATCH, RED_WINS), { type: 'again' }), '44');
  const named = run(m, { type: 'names', names: ['Kevin', ' Andrea '] });
  assert.deepEqual(named, { ...m, names: ['Kevin', 'Andrea'] });
});

test('each way of playing has its own score', () => {
  let m = run(play(FIRST_MATCH, RED_WINS), versusComputer);
  assert.deepEqual(shownScore(m), [0, 0]);
  m = run(m, { type: 'start', mode: 'two', level: 1, names: ['', ''], starter: 1 });
  assert.deepEqual(shownScore(m), [1, 0]);
});

test('setting the score back also covers the finished game on the board', () => {
  let m = play(run(play(FIRST_MATCH, RED_WINS), { type: 'again' }), RED_WINS);
  assert.deepEqual(shownScore(m), [1, 1]);
  m = run(m, { type: 'resetScore' });
  assert.deepEqual(shownScore(m), [0, 0]);
  assert.deepEqual(shownScore(run(m, { type: 'again' })), [0, 0]);
  // In the middle of a game, that game still counts once it's won.
  m = play(run(play(FIRST_MATCH, '112233'), { type: 'resetScore' }), '4');
  assert.deepEqual(shownScore(m), [1, 0]);
});

test('against the computer, undo goes back to your own last turn', () => {
  let m = play(run(FIRST_MATCH, versusComputer), '4433');
  m = run(m, { type: 'undo' });
  assert.equal(m.position, 2);
  // While the computer is still thinking, only your own disc comes back.
  m = run(play(m, '1'), { type: 'undo' });
  assert.equal(m.position, 2);
  m = run(run(FIRST_MATCH, { ...versusComputer, starter: 2 } as Action), { type: 'play', col: 3, at: 0 });
  assert.equal(run(m, { type: 'undo' }), m, "the computer's opening disc stays");
});

test('redo against the computer stops at your turn', () => {
  let m = play(run(FIRST_MATCH, versusComputer), '443355');
  m = run(m, { type: 'undo' }, { type: 'undo' }, { type: 'redo' });
  assert.equal(m.position, 4);
});

test('only the newest games are kept', () => {
  let m = FIRST_MATCH;
  for (let i = 0; i < MAX_PAST + 5; i++) m = run(play(m, RED_WINS, i + 1), { type: 'again' });
  assert.equal(m.past.length, MAX_PAST);
  assert.equal(m.past[0].at, MAX_PAST + 5);
  assert.deepEqual(run(m, { type: 'clearPast' }).past, []);
});

test('names are trimmed and kept short, without cutting an emoji in half', () => {
  assert.equal(cleanName('  Mary   Jo '), 'Mary Jo');
  assert.equal(cleanName('x'.repeat(40)).length, 14);
  assert.equal(cleanName('🦊'.repeat(20)), '🦊'.repeat(14));
});

test('a saved match comes back exactly as it was', () => {
  let m = run(play(FIRST_MATCH, RED_WINS), { type: 'again' });
  m = run(play(m, '4455'), { type: 'undo' });
  const settings = { sound: false, vibration: false, theme: 'dark' } as const;
  assert.deepEqual(readSaved(JSON.parse(JSON.stringify({ settings, match: m }))), { settings, match: m });
});

test('damaged or strange saves never break the game', () => {
  const fresh = readSaved(null).match;
  for (const bad of [undefined, 3, 'x', [], {}, { match: 5 }, { match: { moves: 'abc', score: 9, past: {} } }]) {
    assert.deepEqual(readSaved(bad).match, fresh);
  }
  const m = readSaved({
    settings: { sound: 'yes', theme: 'pink' },
    match: {
      mode: 'three', level: 99, starter: 7, names: [5, 'A'.repeat(99)], position: 900, moves: [3, 3, 3, 3, 3, 3, 3, 1],
      score: { two: [-4, 2.5], computer: ['a', 3] }, past: [{ moves: [1] }, null, { moves: cols(RED_WINS), at: 'soon' }],
    },
  });
  assert.equal(m.settings.theme, 'system');
  assert.deepEqual(m.match.moves, [3, 3, 3, 3, 3, 3]);
  assert.equal(m.match.position, 6);
  assert.deepEqual(m.match.score, { two: [0, 0], computer: [0, 3] });
  assert.equal(m.match.past.length, 1);
  assert.equal(m.match.past[0].winner, 1);
});
