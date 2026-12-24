import { expect } from 'bun:test';
import { Given, Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  configureSounds,
  readSoundsOn,
} from '@product/test-world-harness/sounds-preference';
import { recentPuzzleCues, recentPuzzleSounds } from './puzzle-sound-evidence';

Given(
  '{actor} has since turned sounds on and returned to that unfinished puzzle',
  (w, actor: Actor) => w.s.apply(configureSounds, actor, true)
);
Then("{actor} hears the puzzle's capture sound", async (w, actor: Actor) => {
  expect(await recentPuzzleSounds(w, actor)).toEqual(['capture']);
  expect((await recentPuzzleCues(w, actor)).toSorted()).toEqual([
    'puzzle-solved',
    'rating-gain',
  ]);
});
Then(
  "{actor} cannot hear puzzle sounds while the app's sounds are off",
  async (w, actor: Actor) => {
    expect(await w.s.read(readSoundsOn, actor)).toBe(false);
    expect(await recentPuzzleSounds(w, actor)).toEqual([]);
    expect(await recentPuzzleCues(w, actor)).toEqual([]);
  }
);
