import { expect } from 'bun:test';
import {
  arrangePersonalAttempt,
  finishContentAttempt,
} from '@product/game-puzzle-harness/attempt-fixtures';
import { earlierAttemptResumed } from '@product/game-puzzle-harness/attempt-observations';
import { contentNotice } from '@product/game-puzzle-harness/content-observations';
import { startPublishedPackPuzzle } from '@product/game-puzzle-harness/puzzle-pack-play-actions';
import {
  currentPackProgress,
  rememberedPositionRestored,
} from '@product/game-puzzle-harness/puzzle-pack-progress-observations';
import { resumeEarlierContentAttempt } from '@product/game-puzzle-harness/retained-content-actions';
import { Given, Then, When } from './world';

Given(
  'Bob has completed {string} and {string} in the published pack {string}',
  async (w, first: string, second: string, pack: string) => {
    await w.s.apply(arrangePersonalAttempt, {
      title: first,
      pack,
      puzzles: `${first}, ${second}`,
      completed: true,
    });
    await w.s.apply(startPublishedPackPuzzle, 'bob:phone', second, pack);
    await w.s.apply(finishContentAttempt, 'bob:phone');
  }
);

When('Bob resumes his earlier puzzle attempt', async (w) => {
  await w.s.apply(resumeEarlierContentAttempt, 'bob:phone');
});

Then(
  'Bob has the same unfinished puzzle position in that earlier attempt',
  async (w) => {
    expect(await w.s.read(earlierAttemptResumed, 'bob:phone')).toBe(true);
    expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(true);
  }
);

Then('Bob is told there is no later puzzle position', async (w) => {
  expect(await w.s.read(contentNotice, 'bob:phone')).toBe('PUZZLE_NO_REDO');
});

Then('Bob is not offered an unfinished puzzle', async (w) => {
  expect(await w.s.read(currentPackProgress, 'bob:phone')).toMatchObject({
    next: null,
  });
});
