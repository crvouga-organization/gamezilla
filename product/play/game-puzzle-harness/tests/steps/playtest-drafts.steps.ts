import { expect } from 'bun:test';
import { playtestContentDraft } from '@product/game-puzzle-harness/attempt-actions';
import {
  currentAttemptView,
  ordinaryCompletionTitles,
} from '@product/game-puzzle-harness/attempt-observations';
import { playTwoStepsThroughScreen } from '@product/game-puzzle-harness/attempt-screen-actions';
import { arrangeContentDraft } from '@product/game-puzzle-harness/content-actions';
import { completionRecordCount } from '@product/game-puzzle-harness/offline-observations';
import { Given, Then, When } from './world';

Given(
  'Alice is playtesting her valid puzzle draft {string}',
  async (w, title: string) => {
    await w.s.apply(arrangeContentDraft, 'alice:phone', {
      title,
      valid: true,
    });
    await w.s.apply(playtestContentDraft, 'alice:phone');
  }
);

When('Alice completes that playtest', async (w) => {
  await w.s.apply(playTwoStepsThroughScreen, 'alice:phone');
});

When('Alice playtests her puzzle draft', async (w) => {
  await w.s.apply(playtestContentDraft, 'alice:phone');
});

When('Bob playtests Alice\'s puzzle draft "River"', async (w) => {
  await w.s.apply(playtestContentDraft, 'bob:phone');
});

Then('Alice sees that the playtest is complete', async (w) => {
  expect(await w.s.read(currentAttemptView, 'alice:phone')).toMatchObject({
    complete: true,
    mode: 'playtest',
  });
});

Then(
  'Alice has no ordinary completion for {string}',
  async (w, title: string) => {
    expect(
      await w.s.read(ordinaryCompletionTitles, 'alice:phone')
    ).not.toContain(title);
    expect(await w.s.read(completionRecordCount, 'alice:phone')).toBe(0);
  }
);

Then('Alice can play the private draft {string}', async (w, title: string) => {
  expect(await w.s.read(currentAttemptView, 'alice:phone')).toMatchObject({
    title,
    mode: 'playtest',
    complete: false,
  });
});
