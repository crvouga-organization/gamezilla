import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { migrateLocalSchema } from '@pkgs/sync-engine-client-ts/local-schema-migrate';
import {
  listUnackedWriteRejections,
  mutationStatus,
  readMutationSettlement,
} from '@pkgs/sync-engine-client-ts/mutation-status';
import {
  MutationUploadQueue,
  type MutationUploadQueueOptions,
} from '@pkgs/sync-engine-client-ts/mutation-upload-queue';
import { refuseQueuedOnlineOnly } from '@pkgs/sync-engine-client-ts/online-only-refusal';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
import { syncEngineLocalSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { applied, drain, queueWith } from './mutation-upload-fixture';

async function retryFixture(tab: 'owner' | 'follower' = 'owner') {
  const db = await queueWith(['{}', '{}', '{}']);
  await db.run(sql`UPDATE sync_engine_mutations SET optimistic_writes = 0`);
  await db.run(
    sql`UPDATE sync_engine_mutations SET name = 'find' WHERE seq = 2`
  );
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const retry = new AbortController();
  const sending = Promise.withResolvers<undefined>();
  const response = Promise.withResolvers<undefined>();
  const failed = Promise.withResolvers<unknown>();
  const drained = Promise.withResolvers<undefined>();
  const batches: string[][] = [];
  const options: MutationUploadQueueOptions = {
    db,
    bus: createTableChangeBus(),
    clientId: () => 'client-1',
    postBatch: async (rows) => {
      batches.push(rows.map((row) => row.id));
      if (batches.length === 1) {
        sending.resolve(undefined);
        await response.promise;
      }
      return applied(rows);
    },
    onError: failed.resolve,
    onCommitted: (ids) => {
      if (ids.includes('m-3')) drained.resolve(undefined);
    },
    timers,
    now: clock.now,
  };
  const queue = new MutationUploadQueue(options);
  const origin =
    tab === 'owner'
      ? queue
      : new MutationUploadQueue({ ...options, bus: createTableChangeBus() });
  const releaseOther = queue.trackRetry('m-1', new AbortController().signal);
  const release = origin.trackRetry('m-2', retry.signal);
  queue.start();
  await sending.promise;
  return {
    db,
    retry,
    response,
    failed: failed.promise,
    drained: drained.promise,
    batches,
    stopped: () =>
      db.query(sql<{ id: string }>`SELECT id FROM sync_engine_stopped_retries`),
    wake: () => queue.wake(),
    async close() {
      releaseOther();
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
    expect(await upload.stopped()).toEqual([]);
    expect(
      await drain(upload.db, async (rows) => {
        return applied(rows);
      })
    ).toEqual({
      errors: [],
      refused: [],
    });
    expect(await mutationStatus(upload.db, 'm-2')).toBe('confirmed');
  } finally {
    await upload.close();
  }
});

test('offline refusal removes the stopped retry without changing other queued writes', async () => {
  const upload = await retryFixture('follower');
  try {
    upload.response.reject(new Error('Disconnected'));
    await upload.failed;
    upload.retry.abort();
    expect(await upload.stopped()).toEqual([{ id: 'm-2' }]);
    await refuseQueuedOnlineOnly({
      db: upload.db,
      bus: createTableChangeBus(),
      registry: {
        find: {
          name: 'find',
          requiresOnline: true,
          args: {
            '~standard': {
              version: 1,
              vendor: 'fixture',
              validate: () => ({ value: {} }),
            },
          },
          run() {
            return Promise.resolve();
          },
        },
      },
      clientId: 'client-1',
      now: () => 20_000,
      afterSeq: 0,
    });
    expect(await upload.stopped()).toEqual([]);
    expect(await readMutationSettlement(upload.db, 'm-2')).toMatchObject({
      verdict: { status: 'rejected', code: 'OFFLINE' },
    });
    expect(await mutationStatus(upload.db, 'm-1')).toBe('pending');
    expect(await mutationStatus(upload.db, 'm-3')).toBe('pending');
  } finally {
    await upload.close();
  }
});

test('an existing database gains retry persistence without losing queued work', async () => {
  const db = await queueWith(['{}']);
  const schema = { domainSchema: syncEngineLocalSchema, cacheTableNames: [] };
  try {
    await migrateLocalSchema(db, schema);
    await db.run(sql`DROP TABLE sync_engine_stopped_retries`);
    await migrateLocalSchema(db, schema);
    expect(await mutationStatus(db, 'm-1')).toBe('pending');
    expect(
      await drain(db, async (rows) => {
        return applied(rows);
      })
    ).toEqual({
      errors: [],
      refused: [],
    });
    expect(await mutationStatus(db, 'm-1')).toBe('confirmed');
  } finally {
    await db.disconnect();
  }
});

test('restart skips a cancelled Find while retrying its batch mate, Stop and a new Find in order', async () => {
  const upload = await retryFixture();
  try {
    upload.retry.abort();
    await upload.db.run(sql`
      INSERT INTO sync_engine_mutations (id, name, args, client_id, seq, optimistic_writes)
      VALUES ('stop', 'stop', '{}', 'client-1', 4, 0),
             ('replacement', 'find', '{}', 'client-1', 5, 0)
    `);
    expect(await mutationStatus(upload.db, 'm-2')).toBe('pending');

    const sent: string[] = [];
    const result = await drain(upload.db, async (rows) => {
      sent.push(...rows.map((row) => row.id));
      return applied(rows);
    });
    expect(result.errors).toEqual([]);
    expect(sent).toEqual(['m-1', 'm-3', 'stop', 'replacement']);
    expect(result.refused).toEqual([
      { mutation_id: 'm-2', code: 'RETRY_WITHDRAWN' },
    ]);
    expect(await listUnackedWriteRejections(upload.db, 'client-1')).toEqual([]);
  } finally {
    await upload.close();
  }
});

test.each([
  ['before', 'owner'],
  ['after', 'owner'],
  ['after', 'follower'],
] as const)(
  'stopping %s a transmission failure in the %s tab withdraws only that mutation on retry',
  async (timing, tab) => {
    const upload = await retryFixture(tab);
    try {
      const error = new Error('Disconnected');
      if (timing === 'before') upload.retry.abort();
      upload.response.reject(error);
      expect(await upload.failed).toBe(error);
      if (timing === 'after') upload.retry.abort();
      expect(await upload.stopped()).toEqual([{ id: 'm-2' }]);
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
