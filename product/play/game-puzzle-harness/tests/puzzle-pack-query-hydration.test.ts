import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { arrangePackDraft } from '@product/game-puzzle-harness/puzzle-pack-actions';
import { publishedPackTitles } from '@product/game-puzzle-harness/puzzle-pack-observations';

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
