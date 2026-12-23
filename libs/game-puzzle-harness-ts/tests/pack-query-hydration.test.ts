import { expect, test } from 'bun:test';
import { CONTENT_TARGET } from '@libs/game-puzzle-harness-ts/content-system';
import { arrangePackDraft } from '@libs/game-puzzle-harness-ts/pack-actions';
import { publishedPackTitles } from '@libs/game-puzzle-harness-ts/pack-observations';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';

test('pack publication keeps the session snapshot shape stable after an initially empty catalogue', async () => {
  // regression: puzzle-reference-snapshot-shape-changed
  await using run = await CONTENT_TARGET.open(exampleSetup('6dc38490d4e9b4e4'));
  await run.apply(arrangePackDraft, {
    title: 'Rivers',
    titles: ['River', 'Valley'],
    published: true,
  });
  expect(await run.read(publishedPackTitles, 'Rivers')).toEqual([
    'River',
    'Valley',
  ]);
});
