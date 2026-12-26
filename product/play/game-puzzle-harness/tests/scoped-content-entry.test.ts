import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import {
  currentAttemptView,
  ordinaryCompletionTitles,
} from '@product/game-puzzle-harness/attempt-observations';
import { playTwoStepsThroughScreen } from '@product/game-puzzle-harness/attempt-screen-actions';
import {
  arrangeContentDraft,
  contentClient,
} from '@product/game-puzzle-harness/content-actions';
import { publishContentDraft } from '@product/game-puzzle-harness/content-publication-actions';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { startPublishedThroughScreen } from '@product/game-puzzle-harness/start-screen-actions';
import { readPuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';

test('the shared screen hydrates its requested edition without a global content session', async () => {
  await using run = await CONTENT_TARGET.open(
    exampleSetup('scoped-content-entry', { initialContent: false })
  );
  await run.apply(arrangeContentDraft, 'alice:phone', {
    title: 'River',
    valid: true,
  });
  await run.apply(publishContentDraft, 'alice:phone');
  expect(
    await run.read(
      async (s) =>
        (await readPuzzlePacksLibrary(contentClient(s, 'bob:phone').db))
          .revisions
    )
  ).toEqual([]);
  await run.apply(startPublishedThroughScreen, 'bob:phone', 'River');
  expect(await run.read(currentAttemptView, 'bob:phone')).toMatchObject({
    title: 'River',
    mode: 'ordinary',
    state: 'count:0',
  });
  await run.apply(playTwoStepsThroughScreen, 'bob:phone');
  expect(await run.read(ordinaryCompletionTitles, 'bob:phone')).toEqual([
    'River',
  ]);
});
