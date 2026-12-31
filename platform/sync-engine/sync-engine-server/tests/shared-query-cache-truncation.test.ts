import { expect, test } from 'bun:test';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { allocateTopicPushSeqs } from '@platform/sync-engine-server/allocate-topic-push-seq';
import {
  createSharedQueryCache,
  runQuery,
} from '@platform/sync-engine-server/run-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import { DEFAULT_QUERY_LIMIT } from '@platform/sync-engine-shared/queries-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

const TOPIC = 'system:test-truncated-cache' as const;

async function openTruncatedCacheFixture() {
  const inner = SqlClientImplEmulatesSqlite.open();
  const recordedSql: string[] = [];
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (stmt) => {
      recordedSql.push(stmt.sql);
      return inner.query(stmt);
    },
    run: (stmt) => inner.run(stmt),
    prepare: (stmt) => inner.prepare(stmt),
    transaction: (fn) => inner.transaction(fn),
  };
  await sqlite(syncEngineServerSchema, inner).reconcile();
  await allocateTopicPushSeqs(db, changesTo([TOPIC]), () => 1_000);
  const cache = createSharedQueryCache();
  let cp = 0;
  const auth = {
    actorId: 'alice',
    deviceId: 'dev-a',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(1_000),
  };
  return {
    inner,
    db,
    recordedSql,
    cache,
    auth,
    nextCheckpoint: () => `cp-${String(++cp)}`,
  };
}

test('explicit-limit sharedCacheTopic queries cache clipped snapshots and preserve onTruncated on warm hits', async () => {
  const f = await openTruncatedCacheFixture();
  let executions = 0;
  const clippedQuery = defineQuery({
    hydrates: ['items'],
    name: 'clippedShared',
    limit: 2,
    sharedCacheTopic: TOPIC,
    async run() {
      executions += 1;
      return {
        items: [
          { id: 'a', deleted_at: null },
          { id: 'b', deleted_at: null },
          { id: 'c', deleted_at: null },
        ],
      };
    },
  });
  const clips: string[] = [];
  const invoke = (lastHash?: string) =>
    runQuery(
      {
        db: f.db,
        registry: { clippedShared: clippedQuery },
        auth: f.auth,
        nextCheckpoint: f.nextCheckpoint,
        sharedQueryCache: f.cache,
        onTruncated: (clip) => clips.push(`${clip.queryName}:${clip.limit}`),
      },
      { name: 'clippedShared', params: {}, lastHash }
    );
  try {
    expect((await invoke()).status).toBe('ok');
    const fill = await invoke();
    expect(fill.status).toBe('ok');
    if (fill.status !== 'ok') throw new Error('expected ok');
    expect(executions).toBe(2);

    f.recordedSql.length = 0;
    clips.length = 0;
    expect((await invoke()).status).toBe('ok');
    expect(executions).toBe(2);
    expect(f.recordedSql).toHaveLength(1);
    expect(f.recordedSql[0]).toContain('sync_engine_topic_seq');
    expect(clips).toEqual(['clippedShared:2']);

    clips.length = 0;
    expect(await invoke(fill.hash)).toEqual({ status: 'not_modified' });
    expect(executions).toBe(2);
    expect(clips).toEqual(['clippedShared:2']);
  } finally {
    await f.inner.disconnect();
  }
});

test('default-limit sharedCacheTopic queries that truncate are not cached', async () => {
  const f = await openTruncatedCacheFixture();
  let executions = 0;
  const defaultLimitClipped = defineQuery({
    hydrates: ['items'],
    name: 'defaultLimitClipped',
    sharedCacheTopic: TOPIC,
    async run() {
      executions += 1;
      return {
        items: Array.from({ length: DEFAULT_QUERY_LIMIT + 1 }, (_, i) => ({
          id: `row-${String(i)}`,
          deleted_at: null,
        })),
      };
    },
  });
  const invoke = () =>
    runQuery(
      {
        db: f.db,
        registry: { defaultLimitClipped },
        auth: f.auth,
        nextCheckpoint: f.nextCheckpoint,
        sharedQueryCache: f.cache,
      },
      { name: 'defaultLimitClipped', params: {} }
    );
  try {
    await invoke();
    await invoke();
    await invoke();
    expect(executions).toBe(3);
  } finally {
    await f.inner.disconnect();
  }
});
