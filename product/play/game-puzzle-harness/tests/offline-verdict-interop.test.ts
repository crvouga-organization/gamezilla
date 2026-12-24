import { expect, test } from 'bun:test';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { contentDeviceOnline } from '@product/game-puzzle-harness/offline-actions';
import { arrangeOfflineDraft } from '@product/game-puzzle-harness/offline-fixtures';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { outcome } from '@platform/sync-engine-harness/sync-observations';

// regression: mutation-upload-offline-request-stalls-reconnect
test('the online lifecycle port releases queued content writes without an offline request timeout', async () => {
  await using run = await CONTENT_TARGET.open(
    exampleSetup('offline-puzzle-draft-reconnect')
  );
  await run.apply(arrangeOfflineDraft, 'River');
  const result = await run.read((s) => s.lastResult.get('alice:phone'));
  if (result?.ok !== true)
    throw new Error('The offline write did not reach the queue');
  await run.apply(contentDeviceOnline, 'alice:phone');
  expect(
    await run.until((s) => outcome(s, 'alice:phone', result.mutationId), {
      pred: (verdict) => verdict !== null,
      maxMs: 5000,
    })
  ).toBe('confirmed');
});
