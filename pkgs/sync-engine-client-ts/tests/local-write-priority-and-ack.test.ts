import { expect, test } from 'bun:test';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { attachPipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createMutationClient,
  prefetchMutationCapture,
} from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';
import {
  applyFullMerge,
  applyResultSnapshot,
  applyRowImages,
} from '@pkgs/sync-engine-client-ts/merge';
import { MutationUploadQueue } from '@pkgs/sync-engine-client-ts/mutation-upload-queue';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
import { acknowledgeWriteRejectionMutation } from '@pkgs/sync-engine-shared-ts/acknowledge-write-rejection';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { buildPushAppliedUpsertStatement } from '@pkgs/sync-engine-shared-ts/push-applied';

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
    queue.start();
    expect(await committed.promise).toEqual([queued.mutationId]);
    await queue.stop();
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

test('applyFullMerge pipelines multi-table upserts, snapshot upsert, and commit into two sqlite turns', async () => {
  const { raw, env } = await openFixture();
  const counted = roundTripCountingDb(raw);
  const bus = createTableChangeBus();
  try {
    const deps = {
      db: counted.db,
      registry: {},
      env,
      bus,
      clientId: 'device-1',
    };
    const outcome = await applyFullMerge(deps, {
      scopeHash: 'scope-multi',
      queryName: 'budgetBoard',
      checkpoint: '5',
      hash: 'h-5',
      tables: {
        budget_notes: [
          {
            id: 'n1',
            body: 'first',
            created_at: '2026-12-18T00:00:00.000Z',
            updated_at: '2026-12-18T00:00:00.000Z',
            deleted_at: null,
          },
        ],
        budget_tags: [
          {
            id: 't1',
            label: 'urgent',
            created_at: '2026-12-18T00:00:00.000Z',
            updated_at: '2026-12-18T00:00:00.000Z',
            deleted_at: null,
          },
        ],
      },
    });
    expect(outcome).toBe('applied');
    const waves = counted.waves();
    expect(waves).toHaveLength(2);
    expect(waves[1]?.at(-1)).toBe('COMMIT');
    const [notes, tags, snapshots] = await Promise.all([
      raw.query<{ id: string; body: string }>(
        sql`SELECT id, body FROM budget_notes ORDER BY id`
      ),
      raw.query<{ id: string; label: string }>(
        sql`SELECT id, label FROM budget_tags ORDER BY id`
      ),
      raw.query<{ scope_hash: string; checkpoint: string }>(
        sql`SELECT scope_hash, checkpoint FROM sync_engine_query_snapshots WHERE scope_hash = ${'scope-multi'}`
      ),
    ]);
    expect(notes).toEqual([{ id: 'n1', body: 'first' }]);
    expect(tags).toEqual([{ id: 't1', label: 'urgent' }]);
    expect(snapshots).toEqual([{ scope_hash: 'scope-multi', checkpoint: '5' }]);
  } finally {
    await raw.disconnect();
  }
});

test('applyRowImages pipelines multi-table upserts, checkpoint raise, and commit into two sqlite turns', async () => {
  const { raw, env } = await openFixture();
  const counted = roundTripCountingDb(raw);
  const bus = createTableChangeBus();
  try {
    const deps = {
      db: counted.db,
      registry: {},
      env,
      bus,
      clientId: 'device-1',
    };
    await applyFullMerge(deps, {
      scopeHash: 'scope-live',
      queryName: 'budgetBoard',
      checkpoint: '3',
      hash: 'h-3',
      tables: {},
    });
    counted.reset();
    await applyRowImages(
      deps,
      {
        budget_notes: [
          {
            id: 'n2',
            body: 'live',
            created_at: '2026-12-18T00:00:01.000Z',
            updated_at: '2026-12-18T00:00:01.000Z',
            deleted_at: null,
          },
        ],
        budget_tags: [
          {
            id: 't2',
            label: 'pushed',
            created_at: '2026-12-18T00:00:01.000Z',
            updated_at: '2026-12-18T00:00:01.000Z',
            deleted_at: null,
          },
        ],
      },
      { raise: { checkpoint: '8', scopes: ['scope-live'] } }
    );
    const waves = counted.waves();
    expect(waves).toHaveLength(2);
    expect(waves[1]?.at(-1)).toBe('COMMIT');
    const meta = await raw.query<{ last_checkpoint: string }>(
      sql`SELECT last_checkpoint FROM sync_engine_scope_meta WHERE scope_hash = ${'scope-live'}`
    );
    expect(meta).toEqual([{ last_checkpoint: '8' }]);
  } finally {
    await raw.disconnect();
  }
});

test('applyResultSnapshot pipelines atomic snapshot upsert, retention eviction, and commit into two sqlite turns', async () => {
  const { raw, env } = await openFixture();
  const counted = roundTripCountingDb(raw);
  const bus = createTableChangeBus();
  try {
    const deps = { db: counted.db, env, bus };
    await applyResultSnapshot(deps, {
      scopeHash: 'res-old',
      queryName: 'summary',
      retention: 'opportunistic',
      checkpoint: '1',
      hash: 'h-1',
      result: {
        value: { total: 1 },
        sources: ['budget_notes'],
        sourceAsOf: null,
        period: null,
      },
      isCurrent: () => true,
      pinned: () => new Set(),
      limits: { maxScopes: 1, maxBytes: 1024 * 1024 },
    });
    counted.reset();
    const outcome = await applyResultSnapshot(deps, {
      scopeHash: 'res-new',
      queryName: 'summary',
      retention: 'opportunistic',
      checkpoint: '2',
      hash: 'h-2',
      result: {
        value: { total: 2 },
        sources: ['budget_notes'],
        sourceAsOf: null,
        period: null,
      },
      isCurrent: () => true,
      pinned: () => new Set(['res-new']),
      limits: { maxScopes: 1, maxBytes: 1024 * 1024 },
    });
    expect(outcome).toBe('applied');
    const waves = counted.waves();
    expect(waves).toHaveLength(2);
    expect(waves[1]?.at(-1)).toBe('COMMIT');
    const kept = await raw.query<{ scope_hash: string }>(
      sql`SELECT scope_hash FROM sync_engine_query_snapshots WHERE kind = 'result' ORDER BY scope_hash`
    );
    expect(kept).toEqual([{ scope_hash: 'res-new' }]);
  } finally {
    await raw.disconnect();
  }
});

test('acknowledgeWriteRejection coalesces in one sqlite turn without LocalWriteReplay', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const counted = roundTripCountingDb(raw);
  try {
    await raw.run(sql`
      INSERT INTO sync_engine_write_rejections (
        id, mutation_id, client_id, code, message, meta,
        created_at, updated_at, deleted_at, acknowledged
      ) VALUES (
        ${'srv-rej-1'}, ${'mut-1'}, ${'device-1'}, ${'CONFLICT'}, ${'nope'}, ${null},
        ${'2026-12-18T00:00:00.000Z'}, ${'2026-12-18T00:00:00.000Z'}, ${null}, ${0}
      )
    `);
    const client = createMutationClient({
      db: counted.db,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    counted.reset();
    const res = await client.mutate(acknowledgeWriteRejectionMutation, {
      mutationId: 'mut-1',
    });
    expect(res.ok).toBe(true);
    const waves = counted.waves();
    expect(waves).toHaveLength(1);
    expect(waves[0]?.at(-1)).toBe('COMMIT');
    const rows = await raw.query<{ acknowledged: number }>(
      sql`SELECT acknowledged FROM sync_engine_write_rejections WHERE id = ${'srv-rej-1'}`
    );
    expect(rows).toEqual([{ acknowledged: 1 }]);
  } finally {
    await raw.disconnect();
  }
});
