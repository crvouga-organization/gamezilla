import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import sql from '@platform/sql-shared/sql';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import {
  MutationUploadQueue,
  type MutationUploadQueueOptions,
} from '@platform/sync-engine-client/mutation-upload-queue';
import { refuseQueuedOnlineOnly } from '@platform/sync-engine-client/online-only-refusal';
import { syncEngineLocalSchema } from '@platform/sync-engine-shared/tables';
import {
  listUnackedWriteRejections,
  mutationStatus,
  readMutationSettlement,
} from '@platform/sync-engine-snapshots-client/mutation-status';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  createQueryRetryOutcomes,
  createUnpromptedReads,
} from '@platform/sync-engine-wire-client/query-network-retry';
import { uploadRetryMs } from '@platform/sync-engine-wire-client/upload-retry-delay';
import { applied, drain, queueWith } from './mutation-upload-fixture';

async function retryFixture(tab: 'owner' | 'follower' = 'owner') {
  const db = await queueWith(['{}', '{}', '{}']);
  await db.run(sql`UPDATE sync_engine_mutations SET optimistic_writes = 0`);
  await db.run(
    sql`UPDATE sync_engine_mutations SET name = 'find' WHERE seq = 2`
  );
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const retry = new AbortController();
  const sending = Promise.withResolvers<void>();
  const response = Promise.withResolvers<void>();
  const failed = Promise.withResolvers<unknown>();
  const drained = Promise.withResolvers<void>();
  const batches: string[][] = [];
  const options: MutationUploadQueueOptions = {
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
    expect(await drain(upload.db, async (rows) => applied(rows))).toEqual({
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
          async run() {},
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
    expect(await drain(db, async (rows) => applied(rows))).toEqual({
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

test('a write still waiting after repeated 503s is sent within 20s of recovery', async () => {
  const db = await queueWith(['{}']);
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  let failing = true;
  const attempts: number[] = [];
  const queue = new MutationUploadQueue({
    db,
    bus: createTableChangeBus(),
    clientId: () => 'client-1',
    postBatch: async (rows) => {
      attempts.push(clock.now());
      if (failing) throw new Error('503');
      return applied(rows);
    },
    onError: () => undefined,
    timers,
    now: clock.now,
    random: () => 0,
  });
  const settle = async () => {
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
  };
  const pass = async (ms: number) => {
    for (let waited = 0; waited < ms; waited += 100) {
      clock.advance(100);
      await settle();
    }
  };
  try {
    queue.start();
    await settle();
    await pass(120_000);
    expect(attempts.length).toBeGreaterThan(5);
    failing = false;
    const recoveredAt = clock.now();
    await pass(20_000);
    expect(await mutationStatus(db, 'm-1')).toBe('confirmed');
    expect(attempts.at(-1)).toBeGreaterThanOrEqual(recoveredAt);
  } finally {
    await queue.stop();
    await db.disconnect();
  }
});

test('uploadRetryMs keeps 10s ceiling through 12 errors then escalates, capped at 60s inside the 90s recovery window', () => {
  expect(uploadRetryMs(new Error('503'), 12, () => 0)).toBe(10_000);
  expect(uploadRetryMs(new Error('503'), 12, () => 1)).toBe(12_000);
  expect(uploadRetryMs(new Error('503'), 13, () => 1)).toBe(20_000);
  expect(uploadRetryMs(new Error('503'), 13, () => 0)).toBe(10_000);
  expect(uploadRetryMs(new Error('503'), 15, () => 1)).toBe(60_000);
  expect(uploadRetryMs(new Error('503'), 15, () => 0)).toBe(30_000);
  expect(uploadRetryMs(new Error('503'), 50, () => 1)).toBe(60_000);
  expect(uploadRetryMs(new Error('503'), 50, () => 0)).toBe(30_000);
  for (let attempts = 0; attempts <= 100; attempts += 1) {
    expect(uploadRetryMs(new Error('503'), attempts, () => 1)).toBeLessThanOrEqual(
      60_000
    );
  }
});

test('query network retry applies jitter, caps attempts at 12, and enforces a minimum outcome retry floor', () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  let checks = 0;
  const unprompted = createUnpromptedReads(
    { timers, random: () => 0 },
    {
      signal: () => new AbortController().signal,
      ask: () => undefined,
      check: () => {
        checks += 1;
      },
    }
  );
  const delays: (number | null)[] = [];
  for (let i = 0; i < 13; i += 1) {
    delays.push(unprompted.retry.failed(new Error('offline')));
    clock.advance(60_000);
  }
  expect(delays[0]).toBe(500);
  expect(delays[6]).toBe(30_000);
  expect(delays[12]).toBeNull();
  expect(checks).toBe(12);

  const retried: string[] = [];
  const outcomes = createQueryRetryOutcomes(timers, (scope) =>
    retried.push(scope)
  );
  outcomes.set('games', {
    code: 'slow',
    retryAfterMs: 1,
  });
  clock.advance(249);
  expect(retried).toEqual([]);
  clock.advance(1);
  expect(retried).toEqual(['games']);
  outcomes.stop();
});
