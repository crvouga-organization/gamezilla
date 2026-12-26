import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import {
  arrangePackDraft,
  arrangePackPuzzle,
} from '@product/game-puzzle-harness/puzzle-pack-actions';
import { reorderWhileAddingPuzzle } from '@product/game-puzzle-harness/puzzle-pack-workspace-actions';

test('a pack row menu stays open while an add is saved', async () => {
  await using run = await CONTENT_TARGET.open(
    exampleSetup('pack-menu-during-add')
  );
  await run.apply(arrangePackDraft, {
    title: 'Rivers',
    titles: ['River', 'Valley'],
  });
  await run.apply(arrangePackPuzzle, 'Brook');
  await run.apply(reorderWhileAddingPuzzle);
  expect(await run.read((s) => s.notices.get('menu-open-before-save'))).toBe(
    'true'
  );
  expect(await run.read((s) => s.notices.get('menu-still-mounted'))).toBe(
    'true'
  );
  expect(await run.read((s) => s.notices.get('menu-open-after-save'))).toBe(
    'true'
  );
});
