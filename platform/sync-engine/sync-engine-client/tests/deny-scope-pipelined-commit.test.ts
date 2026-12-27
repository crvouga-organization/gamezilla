import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { attachPipelinedCommit } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { ensureFrameworkSchema } from '@platform/sync-engine-client/local-schema';
import { denyScope } from '@platform/sync-engine-client/merge';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { programDb } from './merge-program.fixture';
import { createSweepEntry } from '@platform/sync-engine-client/subscription-pending';
import { applySweepResponses } from '@platform/sync-engine-client/subscription-runtime-sweep';
import { createTableChangeBus } from '@platform/sync-engine-client/table-change-bus';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readSnapshotRow } from '@platform/sync-engine-snapshots-client/query-snapshots';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';

function emptyObjectSchema() {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) =>
        typeof value === 'object' && value !== null
          ? { value: {} }
          : { issues: [{ message: 'expected object' }] },
    },
  };
}

function okResultSchema() {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) =>
        typeof value === 'object' &&
        value !== null &&
        'ok' in value &&
        typeof value.ok === 'boolean'
          ? { value: { ok: value.ok } }
          : { issues: [{ message: 'expected { ok: boolean }' }] },
    },
  };
}

function spaceIdParamsSchema() {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) =>
        typeof value === 'object' &&
        value !== null &&
        'spaceId' in value &&
        typeof value.spaceId === 'string'
          ? { value: { spaceId: value.spaceId } }
          : { issues: [{ message: 'expected { spaceId: string }' }] },
    },
  };
}

const spaces = defineTable({
  domain: 'spaces',
  name: 'spaces',
  columns: { title: 'text' },
});
const schema = registerTables([spaces]);

function strictPipelinedDb(inner: SqlClient): {
  readonly db: SqlClient;
  readonly ops: string[];
} {
  const ops: string[] = [];
  const wrapTx = (tx: SqlClient): SqlClient => {
    let committed = false;
    const guard = <T>(label: string, exec: () => Promise<T>): Promise<T> => {
      if (committed) {
        return Promise.reject(
          new Error(`unknown transaction: ${label} queued after COMMIT`)
        );
      }
      ops.push(label);
      return exec();
    };
    const wrapped: SqlClient = {
      connect: () => tx.connect(),
      disconnect: () => tx.disconnect(),
      prepare: (q) => tx.prepare(q),
      query: (q) =>
        guard(`query:${q.sql.trim().split(/\s+/)[0]}`, () => tx.query(q)),
      run: (q) => guard(`run:${q.sql.trim().split(/\s+/)[0]}`, () => tx.run(q)),
      transaction: (fn) => fn(wrapped),
    };
    attachPipelinedCommit(wrapped, () => {
      committed = true;
      ops.push('COMMIT');
    });
    return wrapped;
  };
  return {
    ops,
    db: {
      connect: () => inner.connect(),
      disconnect: () => inner.disconnect(),
      prepare: (q) => inner.prepare(q),
      query: (q) => inner.query(q),
      run: (q) => inner.run(q),
      transaction: (fn, mode) =>
        inner.transaction((tx) => fn(wrapTx(tx)), mode),
    },
  };
}

async function openFixture() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await ensureFrameworkSchema(raw);
  await reconcileSqliteSchema(raw, schema);
  let seq = 0;
  const env = {
    actorId: 'anon-1',
    accountId: 'anon-1',
    deviceId: 'device-1',
    isAnon: true,
    now: () => new Date('2026-12-23T06:30:00.000Z'),
    createId: () => `id-${++seq}`,
  };
  return { raw, env };
}

test('denyScope on a brand-new scope commits in one pipelined turn with no writes after COMMIT', async () => {
  const { raw, env } = await openFixture();
  try {
    const { db, ops } = strictPipelinedDb(raw);
    const bus = createTableChangeBus();

    await denyScope(
      { db, bus, env },
      {
        scopeHash: 'scope-billing',
        queryName: 'billingSummary',
        kind: 'result',
      }
    );

    expect(ops).toEqual(['query:SELECT', 'run:INSERT', 'run:UPDATE', 'COMMIT']);
    const row = await readSnapshotRow(raw, 'scope-billing');
    expect(row?.state).toBe('denied');
    expect(row?.query_name).toBe('billingSummary');
    expect(row?.kind).toBe('result');
  } finally {
    await raw.disconnect();
  }
});

// regression: merge-program-commit-before-owner-program-resolves
test('deny merge programs schedule pipelined commit after the owner program resolves', async () => {
  const { raw, env } = await openFixture();
  const order: string[] = [];
  const programmed = programDb(raw, async (_tx, input) => {
    if (input.work.kind !== 'deny') throw new Error('expected deny work');
    order.push('program-started');
    await Promise.resolve();
    order.push('program-resolved');
    return {
      outcome: 'applied',
      changed: ['sync_engine_query_snapshots', 'sync_engine_scope_meta'],
      rebased: false,
      peerEmpty: true,
    };
  });
  const db: SqlClient = {
    connect: () => programmed.connect(),
    disconnect: () => programmed.disconnect(),
    prepare: (q) => programmed.prepare(q),
    query: (q) => programmed.query(q),
    run: (q) => programmed.run(q),
    transaction: (fn, mode) =>
      programmed.transaction(async (tx) => {
        attachPipelinedCommit(tx, () => {
          order.push('commit-scheduled');
        });
        return fn(tx);
      }, mode),
  };
  registerMergeProgram(env, 'program-test.js', false);
  try {
    await denyScope(
      { db, bus: createTableChangeBus(), env },
      {
        scopeHash: 'scope-billing',
        queryName: 'billingSummary',
        kind: 'result',
      }
    );
    expect(order).toEqual([
      'program-started',
      'program-resolved',
      'commit-scheduled',
    ]);
  } finally {
    await raw.disconnect();
  }
});

function sweepQueries() {
  const billingSummary = defineQuery({
    name: 'billingSummary',
    params: emptyObjectSchema(),
    sampleParams: {},
    sources: ['spaces'],
    result: okResultSchema(),
    staleAfterMs: 60_000,
    maxBytes: 1024,
    retention: 'essential',
  });
  const spaceByLink = defineQuery({
    name: 'spaceByLink',
    params: spaceIdParamsSchema(),
    sampleParams: { spaceId: 's1' },
    limit: 1,
    async run() {
      return { spaces: [] };
    },
  });
  return { billingSummary, spaceByLink };
}

function createSweepCtx(
  db: SqlClient,
  env: Awaited<ReturnType<typeof openFixture>>['env']
) {
  const bus = createTableChangeBus();
  return {
    db,
    postQueries: async () => [],
    getMergeDeps: () => ({
      db,
      registry: {},
      env,
      bus,
      clientId: 'client-1',
    }),
    queryRegistry: sweepQueries(),
    onError: (error: unknown) => {
      throw error;
    },
    onSynced: () => undefined,
    ensureBusWatch: () => undefined,
    cleanScopes: new Set<string>(),
    isRunning: () => true,
    activity: createScopeActivity(),
    recordSources: () => undefined,
    pinnedScopes: () => new Set(['scope-billing', 'scope-link']),
    retention: DEFAULT_RETENTION_LIMITS,
  };
}

const SPACE_LINK_OK = {
  status: 'ok' as const,
  checkpoint: '100',
  hash: 'hash-1',
  tables: {
    spaces: [
      {
        id: 'space-1',
        title: 'Alice space',
        created_at: '2026-12-23T06:00:00.000Z',
        updated_at: '2026-12-23T06:00:00.000Z',
        deleted_at: null,
      },
    ],
  },
};

test('a denied query ahead of an entity query in the same sweep still applies and settles both', async () => {
  const { raw, env } = await openFixture();
  try {
    const { db } = strictPipelinedDb(raw);
    const billingEntry = createSweepEntry(
      { name: 'billingSummary', params: {} },
      'scope-billing'
    );
    const linkEntry = createSweepEntry(
      { name: 'spaceByLink', params: { spaceId: 'space-1' } },
      'scope-link'
    );
    const active = [billingEntry, linkEntry];
    const gens = new Map(
      active.map((entry) => [entry.scope, entry.generation])
    );

    await applySweepResponses({
      ctx: createSweepCtx(db, env),
      active,
      gens,
      responses: [{ status: 'denied' }, SPACE_LINK_OK],
    });

    expect(billingEntry.firstDone).toBe(true);
    expect(linkEntry.firstDone).toBe(true);
    await Promise.all([billingEntry.firstSync, linkEntry.firstSync]);
    const storedSpaces = await raw.query(
      sql<{ readonly id: string; readonly title: string }>`
        SELECT id, title FROM spaces WHERE id = ${'space-1'}
      `
    );
    expect(storedSpaces).toEqual([{ id: 'space-1', title: 'Alice space' }]);
  } finally {
    await raw.disconnect();
  }
});
