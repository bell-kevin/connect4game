import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HAND_Y, dropKeyframes, fallMs, yOf } from '../src/lib/drop.ts';

test('the further a disc has to go, the longer it falls', () => {
  for (let row = 1; row < 6; row++) assert.ok(fallMs(row) < fallMs(row - 1));
  assert.ok(fallMs(0) <= 450, 'and never long enough to hold up the game');
});

test('a disc starts where it was held and ends in its place', () => {
  for (let row = 0; row < 6; row++) {
    const { frames, duration } = dropKeyframes(row);
    assert.equal(frames[0].transform, `translateY(${HAND_Y - yOf(row)}px)`);
    assert.match(String(frames[frames.length - 1].transform), /translateY\(-?0px\)/);
    assert.equal(frames[0].offset, 0);
    assert.equal(frames[frames.length - 1].offset, 1);
    for (let i = 1; i < frames.length; i++) assert.ok(frames[i].offset! >= frames[i - 1].offset!);
    assert.ok(Math.abs(frames[1].offset! * duration - fallMs(row)) < 1, 'lands when the sound plays');
  }
});
