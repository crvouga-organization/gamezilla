import { expect, test } from 'bun:test';
import {
  loadEarlierAttemptsThroughScreen,
  seedEqualTimeAttempts,
} from '@product/game-puzzle-harness/attempt-page-actions';
import {
  arrangeContentDraft,
  contentClient,
} from '@product/game-puzzle-harness/content-actions';
import { publishContentDraft } from '@product/game-puzzle-harness/content-publication-actions';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { readAttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';

test('equal-time attempts use the same cursor order in SQLite and the server', async () => {
  // regression: puzzle-attempt-page-equal-time-gap
  await using run = await CONTENT_TARGET.open(
    exampleSetup('equal-time-attempt-page', { initialContent: false })
  );
  await run.apply(arrangeContentDraft, 'alice:phone', {
    title: 'River',
    valid: true,
  });
  await run.apply(publishContentDraft, 'alice:phone');
  await run.apply(seedEqualTimeAttempts);
  await run.apply(loadEarlierAttemptsThroughScreen);
  expect(
    await run.read(
      async (s) =>
        (await readAttemptLibrary(contentClient(s, 'bob:phone').db)).attempts
          .length
    )
  ).toBe(35);
});
