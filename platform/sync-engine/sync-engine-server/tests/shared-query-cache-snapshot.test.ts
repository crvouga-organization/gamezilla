import { expect, test } from 'bun:test';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import {
  attachSnapshotCompanion,
  type SqlClient,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { allocateTopicPushSeqs } from '@platform/sync-engine-server/allocate-topic-push-seq';
import {
  createSharedQueryCache,
  runGroupedQuery,
  runQuery,
} from '@platform/sync-engine-server/run-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import * as z from 'zod';

const TOPIC = 'system:test-snapshot-cache' as const;

type SnapshotMode = 'direct' | 'gated' | 'grouped';

function makeSnapshotQuery(mode: SnapshotMode, onExecute: () => void) {
  const baseDef = {
    hydrates: ['snapshot_items'],
    name: 'snapshotContent',
    params: z.object({ id: z.string() }).strict(),
    sampleParams: { id: 'doc-1' },
    sharedCacheTopic: TOPIC,
    async run(ctx: Pick<QueryCtx, 'db'>, { id }: { readonly id: string }) {
      onExecute();
      const rows = await ctx.db.query(
        sql<{
          readonly id: string;
          readonly status: string;
          readonly deleted_at: string | null;
        }>`SELECT id, status, deleted_at FROM snapshot_items WHERE id = ${id}`
      );
      return { snapshot_items: rows };
    },
  };
  if (mode === 'direct') return defineQuery({ ...baseDef, allowAnon: true });
  if (mode === 'gated') {
    return defineQuery({ ...baseDef, authorize: async () => true });
  }
  return defineQuery({
    ...baseDef,
    authorize: async () => true,
    async runMany(ctx, list) {
      onExecute();
      const rows = await ctx.db.query(
        sql<{
          readonly id: string;
          readonly status: string;
          readonly deleted_at: string | null;
        }>`SELECT id, status, deleted_at FROM snapshot_items`
      );
      return list.map(() => ({ snapshot_items: rows }));
    },
  });
}

function wrapSnapshotDb(
  inner: SqlClient,
  options: {
    readonly onTopicSeqQuery?: () => Promise<void>;
    readonly companionNull?: boolean;
  }
): SqlClient {
  let onTopicSeqQuery = options.onTopicSeqQuery;
  const baseDb: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    run: (stmt) => inner.run(stmt),
    prepare: (stmt) => inner.prepare(stmt),
    transaction: (fn) => inner.transaction(fn),
    query: async (stmt) => {
      if (
        stmt.sql.includes('sync_engine_topic_seq') &&
        onTopicSeqQuery !== undefined
      ) {
        const hook = onTopicSeqQuery;
        onTopicSeqQuery = undefined;
        await Promise.resolve();
        await hook();
      }
      return inner.query(stmt);
    },
  };
  return attachSnapshotCompanion(baseDb, async (query, companion) => {
    const rows = await inner.query(query);
    if (options.companionNull === true) return { rows, companion: null };
    return { rows, companion: await inner.query(companion) };
  });
}

async function openSnapshotFixture(options: {
  readonly mode: SnapshotMode;
  readonly onTopicSeqQuery?: () => Promise<void>;
  readonly companionNull?: boolean;
}) {
  const inner = SqlClientImplEmulatesSqlite.open();
  await sqlite(syncEngineServerSchema, inner).reconcile();
  let now = 1_000;
  let cp = 0;
  let executions = 0;
  await allocateTopicPushSeqs(inner, changesTo([TOPIC]), () => now);
  await inner.run(sql`
    CREATE TABLE IF NOT EXISTS snapshot_items (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      deleted_at TEXT
    )
  `);
  await inner.run(
    sql`INSERT INTO snapshot_items (id, status, deleted_at) VALUES (${'doc-1'}, ${'published'}, ${null})`
  );

  const db = wrapSnapshotDb(inner, options);
  const query = makeSnapshotQuery(options.mode, () => {
    executions += 1;
  });
  const cache = createSharedQueryCache();

  const commitStatus = async (nextStatus: string) => {
    now += 1_000;
    await inner.run(
      sql`UPDATE snapshot_items SET status = ${nextStatus} WHERE id = ${'doc-1'}`
    );
    await allocateTopicPushSeqs(inner, changesTo([TOPIC]), () => now);
  };

  const invoke = async (lastHash?: string) => {
    const deps = {
      db,
      registry: { snapshotContent: query },
      auth: {
        actorId: 'alice',
        deviceId: 'dev-a',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date(now),
      },
      nextCheckpoint: () => `cp-${String(++cp)}`,
      sharedQueryCache: cache,
    };
    const input = {
      name: 'snapshotContent',
      params: { id: 'doc-1' },
      lastHash,
    };
    if (options.mode !== 'grouped') return runQuery(deps, input);
    const [first] = await runGroupedQuery(deps, query, [input]);
    if (first === undefined) throw new Error('expected grouped response');
    return first;
  };

  return { inner, invoke, commitStatus, executions: () => executions };
}

test.each(['direct', 'gated', 'grouped'] as const)(
  'atomic snapshot companion caches on the first cold request (%s)',
  async (mode) => {
    const f = await openSnapshotFixture({ mode });
    try {
      const first = await f.invoke();
      expect(first).toMatchObject({
        status: 'ok',
        snapshotPosition: { topic: TOPIC, number: '1' },
      });
      expect(f.executions()).toBe(1);
      if (first.status !== 'ok') throw new Error('expected ok');

      const second = await f.invoke(first.hash);
      expect(second).toEqual({ status: 'not_modified' });
      expect(f.executions()).toBe(1);

      await f.commitStatus('withdrawn');
      const third = await f.invoke(first.hash);
      expect(third).toMatchObject({
        status: 'ok',
        tables: { snapshot_items: [{ id: 'doc-1', status: 'withdrawn' }] },
      });
      expect(f.executions()).toBe(2);
    } finally {
      await f.inner.disconnect();
    }
  }
);

test.each(['direct', 'gated', 'grouped'] as const)(
  'atomic snapshot companion never caches stale rows when topic seq advances mid-request (%s)',
  async (mode) => {
    let advance: (() => Promise<void>) | undefined;
    const f = await openSnapshotFixture({
      mode,
      onTopicSeqQuery: async () => {
        await advance?.();
      },
    });
    advance = () => f.commitStatus('withdrawn');
    try {
      await f.invoke();
      const second = await f.invoke();
      expect(second).toMatchObject({
        status: 'ok',
        tables: { snapshot_items: [{ id: 'doc-1', status: 'withdrawn' }] },
      });
      expect(f.executions()).toBe(2);
    } finally {
      await f.inner.disconnect();
    }
  }
);

function makeMultiPartQuery(onExecute: () => void) {
  return defineQuery({
    hydrates: ['snapshot_parts'],
    name: 'multiPart',
    allowAnon: true,
    sharedCacheTopic: TOPIC,
    async run(ctx) {
      onExecute();
      const query = sql<{
        readonly id: string;
        readonly deleted_at: string | null;
      }>`SELECT id, deleted_at FROM snapshot_parts`;
      const a = await ctx.db.query(query);
      const b = await ctx.db.query(query);
      return { snapshot_parts: [...a, ...b] };
    },
  });
}

async function openMultiPartFixture() {
  const inner = SqlClientImplEmulatesSqlite.open();
  await sqlite(syncEngineServerSchema, inner).reconcile();
  let now = 1_000;
  let executions = 0;
  let companionReads = 0;
  await allocateTopicPushSeqs(inner, changesTo([TOPIC]), () => now);
  await inner.run(
    sql`CREATE TABLE snapshot_parts (id TEXT PRIMARY KEY, deleted_at TEXT)`
  );
  await inner.run(
    sql`INSERT INTO snapshot_parts (id, deleted_at) VALUES (${'p1'}, ${null})`
  );
  const db = attachSnapshotCompanion(inner, async (query, companion) => {
    companionReads += 1;
    if (companionReads === 2) {
      now += 1_000;
      await allocateTopicPushSeqs(inner, changesTo([TOPIC]), () => now);
    }
    return {
      rows: await inner.query(query),
      companion: await inner.query(companion),
    };
  });
  const multi = makeMultiPartQuery(() => {
    executions += 1;
  });
  const cache = createSharedQueryCache();
  const invoke = () =>
    runQuery(
      {
        db,
        registry: { multiPart: multi },
        auth: {
          actorId: 'alice',
          deviceId: 'dev-a',
          accountId: 'alice',
          isAnon: false,
          now: () => new Date(now),
        },
        nextCheckpoint: () => 'cp-1',
        sharedQueryCache: cache,
      },
      { name: 'multiPart', params: {} }
    );
  return { inner, invoke, executions: () => executions };
}

test('multi-query cold read skips caching when companion seq changes between queries', async () => {
  const f = await openMultiPartFixture();
  try {
    const first = await f.invoke();
    expect(first.status).toBe('ok');
    expect(first).not.toHaveProperty('snapshotPosition');
    expect(f.executions()).toBe(1);
    expect((await f.invoke()).status).toBe('ok');
    expect(f.executions()).toBe(2);
  } finally {
    await f.inner.disconnect();
  }
});

test('null snapshot companion safely skips caching on first cold request', async () => {
  const f = await openSnapshotFixture({ mode: 'direct', companionNull: true });
  try {
    expect(await f.invoke()).not.toHaveProperty('snapshotPosition');
    await f.invoke();
    expect(f.executions()).toBe(2);
  } finally {
    await f.inner.disconnect();
  }
});
