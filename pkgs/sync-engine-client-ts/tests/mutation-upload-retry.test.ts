import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  listUnackedWriteRejections,
  mutationStatus,
  readMutationSettlement,
} from '@pkgs/sync-engine-client-ts/mutation-status';
import { MutationUploadQueue } from '@pkgs/sync-engine-client-ts/mutation-upload-queue';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
import { applied, queueWith } from './mutation-upload-fixture';

async function retryFixture() {
  const db = await queueWith(['{}', '{}', '{}']);
  await db.run(sql`UPDATE sync_engine_mutations SET optimistic_writes = 0`);
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const retry = new AbortController();
  const sending = Promise.withResolvers<void>();
  const response = Promise.withResolvers<void>();
  const failed = Promise.withResolvers<unknown>();
  const drained = Promise.withResolvers<void>();
  const batches: string[][] = [];
  const queue = new MutationUploadQueue({
    db,
    bus: createTableChangeBus(),
    clientId: () => 'client-1',
    postBatch: async (rows) => {
      batches.push(rows.map((row) => row.id));
      if (batches.length === 1) {
        sending.resolve();
        await response.promise;
      }
      return applied(rows);
    },
    onError: failed.resolve,
    onCommitted: (ids) => {
      if (ids.includes('m-3')) drained.resolve();
    },
    timers,
    now: clock.now,
  });
  const release = queue.trackRetry('m-2', retry.signal);
  queue.start();
  await sending.promise;
  return {
    db,
    retry,
    response,
    failed: failed.promise,
    drained: drained.promise,
    batches,
    wake: () => queue.wake(),
    async close() {
      release();
      await queue.stop();
      await db.disconnect();
    },
  };
}

test('stopping retries while sending preserves the eventual acknowledgement', async () => {
  const upload = await retryFixture();
  try {
    upload.retry.abort();
    expect(await mutationStatus(upload.db, 'm-2')).toBe('pending');
    upload.response.resolve();
    await upload.drained;
    expect(upload.batches).toEqual([['m-1', 'm-2'], ['m-3']]);
    expect(await mutationStatus(upload.db, 'm-2')).toBe('confirmed');
  } finally {
    await upload.close();
  }
});

test.each(['before', 'after'] as const)(
  'stopping %s a transmission failure withdraws only that mutation on retry',
  async (timing) => {
    const upload = await retryFixture();
    try {
      const error = new Error('Disconnected');
      if (timing === 'before') upload.retry.abort();
      upload.response.reject(error);
      expect(await upload.failed).toBe(error);
      if (timing === 'after') upload.retry.abort();
      upload.wake();
      await upload.drained;
      expect(upload.batches).toEqual([
        ['m-1', 'm-2'],
        ['m-1', 'm-3'],
      ]);
      expect(await mutationStatus(upload.db, 'm-1')).toBe('confirmed');
      expect(await mutationStatus(upload.db, 'm-3')).toBe('confirmed');
      expect(await readMutationSettlement(upload.db, 'm-2')).toMatchObject({
        verdict: { status: 'rejected', code: 'RETRY_WITHDRAWN' },
        needsRepair: false,
      });
      expect(await listUnackedWriteRejections(upload.db, 'client-1')).toEqual(
        []
      );
    } finally {
      await upload.close();
    }
  }
);
