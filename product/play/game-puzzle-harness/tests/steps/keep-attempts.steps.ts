import { expect } from 'bun:test';
import {
  changeContentAttempt,
  openOtherAttempt,
  restartContentAttempt,
  startStandaloneAttempt,
} from '@product/game-puzzle-harness/attempt-actions';
import { arrangePersonalAttempt } from '@product/game-puzzle-harness/attempt-fixtures';
import {
  currentAttemptView,
  earlierAttemptResumed,
  earlierAttemptVisible,
  keptAttemptStates,
  ordinaryAttemptTitles,
  ordinaryCompletionTitles,
} from '@product/game-puzzle-harness/attempt-observations';
import { playOnAlone } from '@product/game-puzzle-harness/attempt-queue-actions';
import { startPuzzleAgain } from '@product/game-puzzle-harness/attempt-reopen-actions';
import { playTwoStepsThroughScreen } from '@product/game-puzzle-harness/attempt-screen-actions';
import {
  contentDiscoverable,
  contentNotice,
} from '@product/game-puzzle-harness/content-observations';
import { resumeAttemptThroughScreen } from '@product/game-puzzle-harness/edition-rules-actions';
import { reopenContentDevice } from '@product/game-puzzle-harness/offline-actions';
import {
  rememberedEditionKept,
  rememberedPositionRestored,
} from '@product/game-puzzle-harness/puzzle-pack-progress-observations';
import { resumeEarlierContentAttempt } from '@product/game-puzzle-harness/retained-content-actions';
import { Given, Then, When } from './world';

Given(
  'Bob has made progress in the published puzzle {string}',
  async (w, title: string) => {
    await w.s.apply(arrangePersonalAttempt, { title });
  }
);

Given(
  'Bob has completed the published puzzle {string}',
  async (w, title: string) => {
    await w.s.apply(arrangePersonalAttempt, { title, completed: true });
  }
);

Given('Bob has made progress in a puzzle offering undo and redo', async (w) => {
  await w.s.apply(arrangePersonalAttempt, { title: 'River' });
});

Given(
  'Bob has a fresh attempt in a puzzle offering undo and redo',
  async (w) => {
    await w.s.apply(arrangePersonalAttempt, { title: 'River', fresh: true });
  }
);

Given('Bob has undone a puzzle action', async (w) => {
  await w.s.apply(arrangePersonalAttempt, { title: 'River' });
  await w.s.apply(changeContentAttempt, 'bob:phone', { kind: 'undo' });
});

When('Bob starts the standalone puzzle {string}', async (w, title: string) => {
  await w.s.apply(startStandaloneAttempt, 'bob:phone', { title });
});

When('Bob starts the puzzle {string} again', async (w, title: string) => {
  await w.s.apply(startPuzzleAgain, 'bob:phone', title);
});

When('Bob reopens the app', async (w) => {
  await w.s.apply(reopenContentDevice, 'bob:phone');
});

When("Alice opens Bob's saved puzzle attempt", async (w) => {
  await w.s.apply(openOtherAttempt);
});

When('Bob undoes his last puzzle action', async (w) => {
  await w.s.apply(changeContentAttempt, 'bob:phone', { kind: 'undo' });
});

When('Bob redoes that puzzle action', async (w) => {
  await w.s.apply(changeContentAttempt, 'bob:phone', { kind: 'redo' });
});

When('Bob plays a different puzzle action', async (w) => {
  await w.s.apply(playTwoStepsThroughScreen, 'bob:phone');
});

When('Bob restarts that puzzle', async (w) => {
  await w.s.apply(restartContentAttempt, 'bob:phone');
});

Then(
  'Bob has an unfinished attempt at the published edition {string}',
  async (w, title: string) => {
    expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
      title,
      complete: false,
      mode: 'ordinary',
    });
  }
);

Then('Bob is told that puzzle is not available', async (w) => {
  expect(await w.s.read(contentNotice, 'bob:phone')).toBe('PUZZLE_UNAVAILABLE');
});

Then('Bob has no ordinary attempt at {string}', async (w, title: string) => {
  expect(await w.s.read(ordinaryAttemptTitles, 'bob:phone')).not.toContain(
    title
  );
});

Then('Bob has the same unfinished puzzle position', async (w) => {
  expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(true);
  expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
    complete: false,
  });
});

Then('Alice is told that puzzle attempt is private', async (w) => {
  expect(await w.s.read(contentNotice, 'alice:phone')).toBe('private');
});

Then("Alice cannot read Bob's puzzle position", async (w) => {
  expect(await w.s.read(currentAttemptView, 'alice:phone')).toBeNull();
});

Then('Bob sees the preceding puzzle position', async (w) => {
  expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
    state: 'count:0',
  });
});

Then('Bob can redo that puzzle action', async (w) => {
  expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
    canRedo: true,
  });
});

Then('Bob sees the position before his undo', async (w) => {
  expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(true);
});

Then('Bob is told there is no earlier puzzle position', async (w) => {
  expect(await w.s.read(contentNotice, 'bob:phone')).toBe(
    'PUZZLE_NO_EARLIER_POSITION'
  );
});

Then("Bob's fresh puzzle position is unchanged", async (w) => {
  expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(true);
});

Then('Bob cannot redo the replaced puzzle action', async (w) => {
  expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
    canRedo: false,
  });
});

Then("Bob's new puzzle position is kept", async (w) => {
  expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
    state: 'count:2',
  });
});

Then('Bob has a fresh attempt at the same puzzle edition', async (w) => {
  expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
    state: 'count:0',
    complete: false,
  });
  expect(await w.s.read(rememberedEditionKept, 'bob:phone')).toBe(true);
});

Then('Bob can still open his earlier attempt', async (w) => {
  expect(await w.s.read(earlierAttemptVisible, 'bob:phone')).toBe(true);
  await w.s.apply(resumeEarlierContentAttempt, 'bob:phone');
  await w.s.apply(resumeAttemptThroughScreen, 'bob:phone');
  expect(await w.s.read(earlierAttemptResumed, 'bob:phone')).toBe(true);
  expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(true);
});

When('Bob plays on without finishing on his phone', async (w) => {
  await w.s.apply(playOnAlone, 'bob:phone', { kind: 'play', action: 'step1' });
});

When('Bob finishes the puzzle on his phone', async (w) => {
  await w.s.apply(playOnAlone, 'bob:phone', { kind: 'play', action: 'step2' });
});

Then(
  'Bob can choose the position from his phone on his tablet within {int} minutes',
  async (w, minutes: number) => {
    const shown = await w.s.until((s) => keptAttemptStates(s, 'bob:tablet'), {
      pred: (states) => states.includes('count:1'),
      maxMs: minutes * 60_000,
    });
    expect(shown).toEqual(['count:1']);
  }
);

Then(
  "{string} is completed in Bob's progress on his tablet within {int} seconds",
  async (w, title: string, seconds: number) => {
    const completed = await w.s.until(
      (s) => ordinaryCompletionTitles(s, 'bob:tablet'),
      { pred: (titles) => titles.includes(title), maxMs: seconds * 1_000 }
    );
    expect(completed).toEqual([title]);
  }
);

Then(
  "{string} remains completed in Bob's progress",
  async (w, title: string) => {
    expect(await w.s.read(ordinaryCompletionTitles, 'bob:phone')).toContain(
      title
    );
  }
);

Then(
  'Bob can resume the same position at the earlier edition {string}',
  async (w, title: string) => {
    expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(true);
    expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
      title,
    });
  }
);

Then(
  'Bob can start the current puzzle edition {string} separately',
  async (w, title: string) => {
    expect(
      await w.s.until((s) => contentDiscoverable(s, 'bob:phone', title), {
        pred: Boolean,
        maxMs: 5000,
      })
    ).toBe(true);
    const current = await w.s.read(currentAttemptView, 'bob:phone');
    if (current !== null) expect(current).not.toMatchObject({ title });
    await w.s.apply(startStandaloneAttempt, 'bob:phone', { title });
    expect(await w.s.read(currentAttemptView, 'bob:phone')).toMatchObject({
      title,
      mode: 'ordinary',
    });
    if (current !== null) {
      const next = await w.s.read(currentAttemptView, 'bob:phone');
      expect(next?.attemptId).not.toBe(current.attemptId);
      await w.s.apply(startPuzzleAgain, 'bob:phone', String(current.title));
      await w.s.apply(resumeAttemptThroughScreen, 'bob:phone');
      expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(
        true
      );
    }
  }
);
