import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { arrangePackDraft } from '@product/game-puzzle-harness/puzzle-pack-actions';
import { previewDuringPackReorder } from '@product/game-puzzle-harness/puzzle-pack-workspace-actions';

test('preview cannot unmount the pack editor while its chosen order is being saved', async () => {
  // regression: builder-pack-preview-locked-by-puzzle-readable
  // regression: puzzle-pack-preview-drops-pending-order
  await using run = await CONTENT_TARGET.open(
    exampleSetup('pack-preview-during-reorder')
  );
  await run.apply(arrangePackDraft, {
    title: 'Rivers',
    titles: ['River', 'Valley'],
  });
  await run.apply(previewDuringPackReorder);
  expect(await run.read((s) => s.notices.get('pack-preview-pending'))).toBe(
    'true'
  );
});
