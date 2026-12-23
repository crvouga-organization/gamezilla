import { expect, test } from 'bun:test';
import { CONTENT_TARGET } from '@libs/game-puzzle-harness-ts/content-system';
import {
  arrangePackDraft,
  arrangePackPuzzle,
} from '@libs/game-puzzle-harness-ts/pack-actions';
import { reorderWhileAddingPuzzle } from '@libs/game-puzzle-harness-ts/pack-workspace-actions';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';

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
