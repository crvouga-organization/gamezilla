import { expect, test } from 'bun:test';
import { arrangeContentDraft } from '@product/game-puzzle-harness/content-actions';
import { contentDiscoverable } from '@product/game-puzzle-harness/content-observations';
import { contentEditionTitles } from '@product/game-puzzle-harness/content-publication-observations';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { publishThroughScreen } from '@product/game-puzzle-harness/publication-screen-actions';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';

// regression: puzzle-publication-click-before-ready
test('a cold publication screen waits for the saved copy before publishing River', async () => {
  await using run = await CONTENT_TARGET.open(exampleSetup('fc527d55f5afd7c5'));
  await run.apply(arrangeContentDraft, 'alice:phone', {
    title: 'River',
    valid: true,
  });
  await run.apply(publishThroughScreen);
  expect(
    await run.until((s) => contentDiscoverable(s, 'bob:phone', 'River'), {
      pred: Boolean,
      maxMs: 5_000,
    })
  ).toBe(true);
  expect(await run.read(contentEditionTitles)).toContain('River');
});
