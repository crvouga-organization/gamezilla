import { expect, test } from 'bun:test';
import { createContentDraft } from '@product/game-puzzle-harness/content-actions';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { outcome } from '@platform/sync-engine-harness/sync-observations';

// regression: puzzle-content-harness-unpolled-verdict
// regression: puzzle-content-ports-lost-on-replay
test('the content adapter drives a pollable upload verdict to confirmation', async () => {
  await using run = await CONTENT_TARGET.open(
    exampleSetup('pollable-content-verdict')
  );
  await run.apply(createContentDraft, 'alice:phone', 'River');
  const result = await run.read((s) => s.lastResult.get('alice:phone'));
  expect(result?.ok).toBe(true);
  if (result?.ok !== true) throw new Error('The fixture mutation was refused');
  expect(
    await run.read((s) => outcome(s, 'alice:phone', result.mutationId))
  ).toBe('confirmed');
});
