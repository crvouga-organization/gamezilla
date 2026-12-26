import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import {
  attachPipelinedCommit,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import {
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  createMutationClient,
  prefetchMutationCapture,
} from '@platform/sync-engine-client/create-mutation-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-client/local-schema';
import {
  applyFullMerge,
  applyResultSnapshot,
  applyRowImages,
} from '@platform/sync-engine-client/merge';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { bindTxToDb } from '@platform/sync-engine-client/merge-upsert';
import { MutationUploadQueue } from '@platform/sync-engine-client/mutation-upload-queue';
import { isOptimisticPeerCacheKnownEmpty } from '@platform/sync-engine-client/optimistic-peer-rows';
import { createTableChangeBus } from '@platform/sync-engine-client/table-change-bus';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { buildPushAppliedUpsertStatement } from '@platform/sync-engine-shared/push-applied';

const budgetNotes = defineTable({
  domain: 'budget',
  name: 'budget_notes',
  columns: {
    body: 'text',
  },
});
const budgetTags = defineTable({
  domain: 'budget',
  name: 'budget_tags',
  columns: {
    label: 'text',
  },
});
const budgetSchema = registerTables([budgetNotes, budgetTags]);

function noteArgsSchema() {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) => {
        if (
          typeof value === 'object' &&
          value !== null &&
          'id' in value &&
          'body' in value &&
          typeof value.id === 'string' &&
          typeof value.body === 'string'
        ) {
          return { value: { id: value.id, body: value.body } };
        }
        return { issues: [{ message: 'invalid note args' }] };
      },
    },
  };
}

async function openFixture() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await ensureFrameworkSchema(raw);
  await reconcileSqliteSchema(raw, budgetSchema);
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-18T00:00:00.000Z'),
    createId,
  };
  return { raw, env, createId };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 32; i += 1) await Promise.resolve();
}

function roundTripCountingDb(inner: SqlClient) {
  const waves: string[][] = [];
  let inFlight = 0;
  let currentWave: string[] | null = null;
  const record = async <T>(
    sqlText: string,
    exec: () => Promise<T>
  ): Promise<T> => {
    if (inFlight === 0) {
      currentWave = [];
      waves.push(currentWave);
    }
    currentWave?.push(sqlText);
    inFlight += 1;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await exec();
    } finally {
      inFlight -= 1;
    }
  };
  const wrapTx = (tx: SqlClient): SqlClient => {
    const wrapped: SqlClient = {
      connect: () => tx.connect(),
      disconnect: () => tx.disconnect(),
      prepare: (q) => tx.prepare(q),
      query: (q) => record(q.sql, () => tx.query(q)),
      run: (q) => record(q.sql, () => tx.run(q)),
      runBatch: (statements) =>
        record(
          statements.map((statement) => statement.sql).join('\n'),
          async () => {
            for (const statement of statements) await tx.run(statement);
          }
        ),
      transaction: (fn) => fn(wrapped),
    };
    attachPipelinedCommit(wrapped, () => {
      currentWave?.push('COMMIT');
    });
    return wrapped;
  };
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => inner.query(q),
    run: (q) => inner.run(q),
    transaction: (fn) => inner.transaction((tx) => fn(wrapTx(tx))),
  };
  bindTxToDb(db, inner);
  return {
    db,
    waves: () => waves.map((wave) => [...wave]),
    reset: () => {
      waves.length = 0;
    },
  };
}

function createModeRecordingDb(
  raw: SqlClient,
  modes: Array<SqlTransactionMode | undefined>
): SqlClient {
  return {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: (fn, mode) => {
      modes.push(mode);
      return raw.transaction(fn, mode);
    },
  };
}

function noteMutation(
  name: string,
  order: string[],
  options?: {
    readonly startedByApp?: true;
    readonly gateFirst?: Promise<void>;
  }
) {
  let gated = false;
  return defineMutation({
    name,
    ...(options?.startedByApp ? { startedByApp: true } : {}),
    args: noteArgsSchema(),
    async run({ tx }, args) {
      order.push(`${name}:${args.id}`);
      if (options?.gateFirst !== undefined && !gated) {
        gated = true;
        await options.gateFirst;
      }
      await tx.run(sql`
        INSERT INTO budget_notes (id, body)
        VALUES (${args.id}, ${args.body})
      `);
    },
  });
}

test('foreground mutations use foreground-local-write mode and overtake queued automatic mutations', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const order: string[] = [];
  const modes: Array<SqlTransactionMode | undefined> = [];
  const firstGate = Promise.withResolvers<void>();
  try {
    const autoMut = noteMutation('auto', order, {
      startedByApp: true,
      gateFirst: firstGate.promise,
    });
    const userMut = noteMutation('user', order);
    const client = createMutationClient({
      db: createModeRecordingDb(raw, modes),
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });

    const first = client.mutate(autoMut, { id: 'a1', body: 'first' });
    await flushMicrotasks();
    const secondAuto = client.mutate(autoMut, { id: 'a2', body: 'second' });
    const foreground = client.mutate(userMut, { id: 'u1', body: 'tap' });
    firstGate.resolve();
    const results = await Promise.all([first, secondAuto, foreground]);
    await client.drain();
    expect(results.every((r) => r.ok)).toBe(true);
    expect(order).toEqual(['auto:a1', 'user:u1', 'auto:a2']);
    expect(modes).toEqual([undefined, 'foreground-local-write', undefined]);
  } finally {
    firstGate.resolve();
    await raw.disconnect();
  }
});

const parkedTimers = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

const appliedAckResponse = (batch: readonly { id: string; seq: number }[]) => ({
  ok: true as const,
  serverTimeMs: Date.parse('2026-12-18T00:00:05.000Z'),
  ackSeq: batch.at(-1)?.seq ?? 0,
  verdicts: batch.map((row) => ({
    mutationId: row.id,
    status: 'applied' as const,
  })),
  topicPushSeqs: { 'user:alice': '7', 'space:s1': '12' },
});

test('upload acknowledgement batches verdicts, optimistic cleanup, and push cursors into one pipelined sqlite turn', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const counted = roundTripCountingDb(raw);
  try {
    const saveNote = noteMutation('saveNoteForUploadAck', []);
    const client = createMutationClient({
      db: raw,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    const queued = await client.mutate(saveNote, { id: 'n1', body: 'ack' });
    expect(queued.ok).toBe(true);
    if (!queued.ok) return;

    const committed = Promise.withResolvers<readonly string[]>();
    const queue = new MutationUploadQueue({
      db: counted.db,
      bus: createTableChangeBus(),
      clientId: () => 'device-1',
      postBatch: async (batch) => appliedAckResponse(batch),
      onCommitted: (ids) => committed.resolve(ids),
      onError: (err) => {
        throw err;
      },
      timers: parkedTimers,
      now: () => Date.parse('2026-12-18T00:00:05.000Z'),
    });

    counted.reset();
    expect(isOptimisticPeerCacheKnownEmpty(raw)).toBe(false);
    queue.start();
    expect(await committed.promise).toEqual([queued.mutationId]);
    await queue.stop();
    expect(isOptimisticPeerCacheKnownEmpty(raw)).toBe(true);
    const waves = counted.waves();
    expect(waves).toHaveLength(1);
    expect(waves[0]?.at(-1)).toBe('COMMIT');
    const pushRows = await raw.query(sql<{
      topic: string;
      last_push_seq: string;
    }>`
      SELECT topic, last_push_seq
      FROM sync_engine_push_applied
      WHERE deleted_at IS NULL
      ORDER BY topic ASC
    `);
    expect(pushRows).toEqual([
      { topic: 'space:s1', last_push_seq: '12' },
      { topic: 'user:alice', last_push_seq: '7' },
    ]);
  } finally {
    await raw.disconnect();
  }
});

test('an acknowledgement names the topics whose earlier changes are still on their way', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  try {
    const client = createMutationClient({
      db: raw,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    await client.mutate(noteMutation('saveNoteAfterOthers', []), {
      id: 'n1',
      body: 'mine',
    });
    for (const [topic, pushSeq] of [
      ['user:alice', '5'],
      ['space:s1', '11'],
    ] as const) {
      const statement = buildPushAppliedUpsertStatement(
        topic,
        pushSeq,
        '2026-12-18T00:00:01.000Z'
      );
      if (statement !== null) await raw.run(statement);
    }
    const skipped = Promise.withResolvers<readonly string[]>();
    const queue = new MutationUploadQueue({
      db: raw,
      bus: createTableChangeBus(),
      clientId: () => 'device-1',
      postBatch: async (batch) => appliedAckResponse(batch),
      onPushesSkipped: skipped.resolve,
      onError: (err) => {
        throw err;
      },
      timers: parkedTimers,
      now: () => Date.parse('2026-12-18T00:00:05.000Z'),
    });

    queue.start();
    expect(await skipped.promise).toEqual(['user:alice']);
    await queue.stop();
  } finally {
    await raw.disconnect();
  }
});

test('buildPushAppliedUpsertStatement preserves monotonic sequences and replaces legacy wall-clock cursors in sqlite', async () => {
  const { raw } = await openFixture();
  try {
    for (const [topic, seq] of [
      ['space:s1', '12'],
      ['user:alice', '7'],
      ['space:s1', '9'],
    ] as const) {
      const stmt = buildPushAppliedUpsertStatement(
        topic,
        seq,
        '2026-12-18T00:00:06.000Z'
      );
      expect(stmt).not.toBeNull();
      if (stmt !== null) await raw.run(stmt);
    }
    await raw.run(sql`
      UPDATE sync_engine_push_applied
      SET last_push_seq = ${'1000000000000000'}
      WHERE topic = ${'user:alice'}
    `);
    const replaceLegacy = buildPushAppliedUpsertStatement(
      'user:alice',
      '2',
      '2026-12-18T00:00:07.000Z'
    );
    expect(replaceLegacy).not.toBeNull();
    if (replaceLegacy !== null) await raw.run(replaceLegacy);
    const afterUpserts = await raw.query(sql<{
      topic: string;
      last_push_seq: string;
    }>`
      SELECT topic, last_push_seq
      FROM sync_engine_push_applied
      WHERE deleted_at IS NULL
      ORDER BY topic ASC
    `);
    expect(afterUpserts).toEqual([
      { topic: 'space:s1', last_push_seq: '12' },
      { topic: 'user:alice', last_push_seq: '2' },
    ]);
  } finally {
    await raw.disconnect();
  }
});

test('applyFullMerge and applyRowImages collapse to at most 2 pipelined sqlite turns', async () => {
  const { raw, env } = await openFixture();
  const counted = roundTripCountingDb(raw);
  const deps = {
    db: counted.db,
    registry: {},
    env,
    bus: createTableChangeBus(),
    clientId: 'device-1',
  };
  try {
    counted.reset();
    expect(
      await applyFullMerge(deps, {
        scopeHash: 'scope-full',
        queryName: 'notesAndTags',
        checkpoint: '10',
        hash: 'hash-1',
        tables: {
          budget_notes: [{ id: 'n1', body: 'one', deleted_at: null }],
          budget_tags: [{ id: 't1', label: 'urgent', deleted_at: null }],
        },
      })
    ).toBe('applied');
    expect(counted.waves().length).toBeLessThanOrEqual(2);
    expect(counted.waves().at(-1)?.at(-1)).toBe('COMMIT');

    counted.reset();
    expect(
      await applyRowImages(
        deps,
        {
          budget_notes: [{ id: 'n2', body: 'two', deleted_at: null }],
          budget_tags: [{ id: 't2', label: 'live', deleted_at: null }],
        },
        {
          topic: 'user:alice',
          pushSeq: '11',
          checkpoint: '11',
          scopes: [{ scope: 'scope-full', queryName: 'notesAndTags' }],
          rowScopes: new Set(['scope-full']),
        }
      )
    ).toBe('applied');
    expect(counted.waves().length).toBeLessThanOrEqual(2);
    expect(counted.waves().at(-1)?.at(-1)).toBe('COMMIT');
  } finally {
    await raw.disconnect();
  }
});

test('applyResultSnapshot collapses reads, upsert, eviction, and commit to at most 2 sqlite turns', async () => {
  const { raw, env } = await openFixture();
  const counted = roundTripCountingDb(raw);
  const deps = {
    db: counted.db,
    registry: {},
    env,
    bus: createTableChangeBus(),
    clientId: 'device-1',
  };
  const resultBase = {
    queryName: 'summary',
    retention: 'opportunistic',
    isCurrent: () => true,
    pinned: () => new Set<string>(['scope-result-2']),
    limits: { maxScopes: 1, maxBytes: 1024 * 1024 },
  };
  try {
    expect(
      await applyResultSnapshot(deps, {
        ...resultBase,
        scopeHash: 'scope-result-1',
        checkpoint: '12',
        hash: 'res-1',
        result: {
          value: { count: 1 },
          sources: ['budget_notes'],
          sourceAsOf: '12',
          period: null,
        },
      })
    ).toBe('applied');

    counted.reset();
    expect(
      await applyResultSnapshot(deps, {
        ...resultBase,
        scopeHash: 'scope-result-2',
        checkpoint: '13',
        hash: 'res-2',
        result: {
          value: { count: 2 },
          sources: ['budget_notes'],
          sourceAsOf: '13',
          period: null,
        },
      })
    ).toBe('applied');
    expect(counted.waves().length).toBeLessThanOrEqual(2);
    expect(counted.waves().at(-1)?.at(-1)).toBe('COMMIT');
    const remainingSnapshots = await raw.query(sql<{ scope_hash: string }>`
      SELECT scope_hash
      FROM sync_engine_query_snapshots
      WHERE kind = 'result' AND deleted_at IS NULL
    `);
    expect(remainingSnapshots).toEqual([{ scope_hash: 'scope-result-2' }]);
  } finally {
    await raw.disconnect();
  }
});

test('foreground mutation is not blocked when an automatic mutation is queued behind background SQLite work', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const order: string[] = [];
  const bgBlocked = Promise.withResolvers<void>();
  let automaticWaiting: (() => void) | null = null;
  let automaticEnteredQueue = false;
  const prioritizedDb: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: async (fn, mode) => {
      if (mode !== 'foreground-local-write') {
        automaticEnteredQueue = true;
        automaticWaiting?.();
        await bgBlocked.promise;
      }
      return raw.transaction(fn, mode);
    },
  };
  try {
    const autoMut = noteMutation('auto', order, { startedByApp: true });
    const userMut = noteMutation('user', order);
    const client = createMutationClient({
      db: prioritizedDb,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });

    const autoQueued = new Promise<void>((resolve) => {
      automaticWaiting = resolve;
    });
    const autoPending = client.mutate(autoMut, { id: 'a1', body: 'bg' });
    await autoQueued;
    expect(automaticEnteredQueue).toBe(true);

    const fgResult = await client.mutate(userMut, { id: 'u1', body: 'tap' });
    expect(fgResult.ok).toBe(true);
    expect(order).toEqual(['user:u1']);

    bgBlocked.resolve();
    expect((await autoPending).ok).toBe(true);
    expect(order).toEqual(['user:u1', 'auto:a1']);
    await client.drain();
  } finally {
    bgBlocked.resolve();
    await raw.disconnect();
  }
});

test('merge program prepares replay modules outside the SQLite transaction so foreground writes do not stall', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const replayPrepareStarted = Promise.withResolvers<void>();
  const releaseReplayPrepare = Promise.withResolvers<void>();
  const events: string[] = [];
  let inTransaction = false;
  const preparedTargets: string[] = [];
  const db: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: async (fn, mode) => {
      if (mode === 'foreground-local-write') {
        const result = await raw.transaction(fn, mode);
        events.push('fg-write');
        return result;
      }
      inTransaction = true;
      try {
        return await raw.transaction(async (tx) => {
          transactionPrograms.set(tx, async () => {
            events.push('merge-program-tx');
            return {
              outcome: 'applied',
              rebased: false,
              changed: [],
              peerEmpty: false,
            };
          });
          return fn(tx);
        }, mode);
      } finally {
        inTransaction = false;
      }
    },
  };
  transactionProgramPreparers.set(db, async ({ input }) => {
    expect(inTransaction).toBe(false);
    const target =
      typeof input === 'object' && input !== null && 'target' in input
        ? String(input.target)
        : 'unknown';
    preparedTargets.push(target);
    if (target === 'replay') {
      replayPrepareStarted.resolve();
      await releaseReplayPrepare.promise;
    }
  });
  registerMergeProgram(env, 'program-test.js', false);

  try {
    const client = createMutationClient({
      db,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    expect(
      (await client.mutate(noteMutation('seed', []), { id: 'n1', body: 'a' }))
        .ok
    ).toBe(true);
    events.length = 0;

    const mergePending = applyRowImages(
      {
        db,
        registry: {},
        env,
        bus: createTableChangeBus(),
        clientId: 'device-1',
      },
      { budget_notes: [{ id: 'n2', body: 'server', deleted_at: null }] }
    );
    await replayPrepareStarted.promise;

    expect(
      (await client.mutate(noteMutation('move', []), { id: 'n3', body: 'tap' }))
        .ok
    ).toBe(true);
    expect(events).toEqual(['fg-write']);

    releaseReplayPrepare.resolve();
    expect(await mergePending).toBe('applied');
    expect(preparedTargets).toEqual(['base', 'replay']);
    expect(events).toEqual(['fg-write', 'merge-program-tx']);
  } finally {
    releaseReplayPrepare.resolve();
    await raw.disconnect();
  }
});
