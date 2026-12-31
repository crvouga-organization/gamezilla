import { expect, test } from 'bun:test';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { allocateTopicPushSeqs } from '@platform/sync-engine-server/allocate-topic-push-seq';
import {
  createSharedQueryCache,
  prefetchSharedTopicSeqs,
  runGroupedQuery,
  runQuery,
} from '@platform/sync-engine-server/run-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import * as z from 'zod';

const TOPIC = 'system:test-content' as const;

function wrapRecordingDb(inner: SqlClient) {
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
  return { db, recordedSql };
}

async function openSeededFixture() {
  const inner = SqlClientImplEmulatesSqlite.open();
  const { db, recordedSql } = wrapRecordingDb(inner);
  await sqlite(syncEngineServerSchema, inner).reconcile();
  let now = 1_000;
  let executions = 0;
  let status = 'published';
  let cp = 0;
  await allocateTopicPushSeqs(db, changesTo([TOPIC]), () => now);
  const contentQuery = defineQuery({
    hydrates: ['items'],
    name: 'publicContent',
    params: z.object({ id: z.string() }).strict(),
    sampleParams: { id: 'doc-1' },
    entryChannel: () => [TOPIC],
    sharedCacheTopic: TOPIC,
    async run(_ctx, { id }) {
      executions += 1;
      return {
        items: [{ id, status, updated_at: String(now), deleted_at: null }],
      };
    },
  });
  const cache = createSharedQueryCache();
  const invoke = (actorId: string, lastHash?: string) =>
    runQuery(
      {
        db,
        registry: { publicContent: contentQuery },
        auth: {
          actorId,
          deviceId: `dev-${actorId}`,
          accountId: actorId,
          isAnon: false,
          now: () => new Date(now),
        },
        nextCheckpoint: () => `cp-${String(++cp)}`,
        sharedQueryCache: cache,
      },
      { name: 'publicContent', params: { id: 'doc-1' }, lastHash }
    );
  return {
    db,
    invoke,
    getExecutions: () => executions,
    recordedSql,
    clearRecordedSql: () => {
      recordedSql.length = 0;
    },
    withdraw: async () => {
      status = 'withdrawn';
      now += 1_000;
      await allocateTopicPushSeqs(db, changesTo([TOPIC]), () => now);
    },
  };
}

test('shared query cache reuses response and hash until topic seq advances', async () => {
  const f = await openSeededFixture();
  try {
    const first = await f.invoke('alice');
    expect(first.status).toBe('ok');
    expect(f.getExecutions()).toBe(1);
    if (first.status !== 'ok') throw new Error('expected ok');

    const filled = await f.invoke('bob');
    expect(f.getExecutions()).toBe(2);
    if (filled.status !== 'ok') throw new Error('expected ok');
    expect(filled.hash).toBe(first.hash);

    const cached = await f.invoke('bob');
    expect(f.getExecutions()).toBe(2);
    if (cached.status !== 'ok') throw new Error('expected ok');
    expect(cached.hash).toBe(first.hash);

    expect(await f.invoke('carol', first.hash)).toEqual({
      status: 'not_modified',
    });
    expect(f.getExecutions()).toBe(2);

    f.clearRecordedSql();
    const warm = await f.invoke('dave');
    expect(warm.status).toBe('ok');
    expect(f.recordedSql).toHaveLength(1);
    expect(f.recordedSql[0]).toContain('sync_engine_topic_seq');

    await f.withdraw();
    const afterWithdraw = await f.invoke('carol', first.hash);
    expect(f.getExecutions()).toBe(3);
    if (afterWithdraw.status !== 'ok' || !('tables' in afterWithdraw)) {
      throw new Error('expected entity snapshot');
    }
    expect(afterWithdraw.tables['items']?.[0]?.['status']).toBe('withdrawn');
    expect(afterWithdraw.hash).not.toBe(first.hash);

    const warmAfterWithdraw = await f.invoke('dave');
    expect(f.getExecutions()).toBe(3);
    expect(warmAfterWithdraw).toMatchObject({
      status: 'ok',
      hash: afterWithdraw.hash,
    });
  } finally {
    await f.db.disconnect();
  }
});

test('shared query cache bypasses safely when no sync_engine_topic_seq row exists', async () => {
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
  let calls = 0;
  const query = defineQuery({
    hydrates: ['items'],
    name: 'unseededContent',
    sharedCacheTopic: TOPIC,
    async run() {
      calls += 1;
      return { items: [{ id: String(calls), deleted_at: null }] };
    },
  });
  const cache = createSharedQueryCache();
  const runOnce = () =>
    runQuery(
      {
        db,
        registry: { unseededContent: query },
        auth: {
          actorId: 'alice',
          deviceId: 'dev-a',
          accountId: 'alice',
          isAnon: false,
          now: () => new Date(0),
        },
        nextCheckpoint: () => 'cp-1',
        sharedQueryCache: cache,
      },
      { name: 'unseededContent', params: {} }
    );
  await runOnce();
  await runOnce();
  expect(calls).toBe(2);
  const rows = await db.query(
    sql<{ readonly id: string }>`SELECT id FROM sync_engine_topic_seq`
  );
  expect(rows).toHaveLength(0);
  await db.disconnect();
});

test('multi-topic allocations lock the same rows in the same order regardless of caller order', async () => {
  const fixture = await openSeededFixture();
  const sqlParameters: unknown[][] = [];
  const db: SqlClient = {
    ...fixture.db,
    query: (statement) => {
      sqlParameters.push([...statement.values]);
      return fixture.db.query(statement);
    },
  };
  try {
    const first = await allocateTopicPushSeqs(
      db,
      changesTo(['user:b', 'user:a'], ['notes']),
      () => 1000
    );
    const second = await allocateTopicPushSeqs(
      db,
      changesTo(['user:a', 'user:b'], ['notes']),
      () => 1000
    );
    expect(sqlParameters[0]).toEqual(sqlParameters[1]);
    expect(first.get('user:a')).toBe('1');
    expect(second.get('user:a')).toBe('2');
  } finally {
    await db.disconnect();
  }
});

const PLATFORM_TOPIC = 'system:test-platform' as const;
const USER_TOPIC = 'system:test-user' as const;

function makeTieredQuery(onRun: () => number) {
  return defineQuery({
    hydrates: ['items'],
    name: 'tieredContent',
    params: z.object({ id: z.string() }).strict(),
    sampleParams: { id: 'bundled:1' },
    sharedCacheTopic: USER_TOPIC,
    sharedCacheTopicFor: ({ id }) =>
      id.startsWith('bundled:') ? PLATFORM_TOPIC : USER_TOPIC,
    async run(_ctx, { id }) {
      return { items: [{ id, run: onRun(), deleted_at: null }] };
    },
  });
}

async function openTieredCacheFixture() {
  const inner = SqlClientImplEmulatesSqlite.open();
  const { db, recordedSql } = wrapRecordingDb(inner);
  await sqlite(syncEngineServerSchema, inner).reconcile();
  let now = 1_000;
  let executions = 0;
  await allocateTopicPushSeqs(db, changesTo([PLATFORM_TOPIC]), () => now);
  await allocateTopicPushSeqs(db, changesTo([USER_TOPIC]), () => now);
  const query = makeTieredQuery(() => (executions += 1));
  const cache = createSharedQueryCache();
  const registry = { tieredContent: query };
  const runOnce = (id: string) => {
    const batchTopicSeqs = new Map<string, string | null>();
    const batchTopicSeqPromises = new Map<string, Promise<string | null>>();
    prefetchSharedTopicSeqs(
      { db, registry, batchTopicSeqs, batchTopicSeqPromises },
      ['tieredContent'],
      [{ name: 'tieredContent', params: { id } }]
    );
    return runQuery(
      {
        db,
        registry,
        auth: {
          actorId: 'alice',
          deviceId: 'dev-a',
          accountId: 'alice',
          isAnon: false,
          now: () => new Date(now),
        },
        nextCheckpoint: () => 'cp-1',
        sharedQueryCache: cache,
        batchTopicSeqs,
        batchTopicSeqPromises,
      },
      { name: 'tieredContent', params: { id } }
    );
  };
  const bump = async (topic: typeof PLATFORM_TOPIC | typeof USER_TOPIC) => {
    now += 100;
    await allocateTopicPushSeqs(db, changesTo([topic]), () => now);
  };
  return {
    db,
    recordedSql,
    platformTopic: PLATFORM_TOPIC,
    userTopic: USER_TOPIC,
    runOnce,
    bump,
    executions: () => executions,
  };
}

test('sharedCacheTopicFor isolates bundled cache entries from unrelated topic invalidations and prefetches exact topics', async () => {
  const fixture = await openTieredCacheFixture();
  try {
    await fixture.runOnce('bundled:pack-1');
    await fixture.runOnce('user:pack-1');
    await fixture.runOnce('bundled:pack-1');
    await fixture.runOnce('user:pack-1');
    expect(fixture.executions()).toBe(4);

    await fixture.bump(fixture.userTopic);
    fixture.recordedSql.length = 0;
    await fixture.runOnce('bundled:pack-1');
    expect(fixture.executions()).toBe(4);
    expect(
      fixture.recordedSql.filter((s) => s.includes('sync_engine_topic_seq'))
    ).toHaveLength(1);

    await fixture.runOnce('user:pack-1');
    expect(fixture.executions()).toBe(5);

    await fixture.bump(fixture.platformTopic);
    await fixture.runOnce('bundled:pack-1');
    expect(fixture.executions()).toBe(6);
  } finally {
    await fixture.db.disconnect();
  }
});

type RaceMode = 'direct' | 'gated' | 'grouped';

function makeRaceQuery(mode: RaceMode, getStatus: () => string) {
  const baseDef = {
    hydrates: ['items'],
    name: 'publicContent',
    sharedCacheTopic: TOPIC,
    async run() {
      return { items: [{ id: 'doc', status: getStatus(), deleted_at: null }] };
    },
  };
  if (mode === 'direct') return defineQuery({ ...baseDef, allowAnon: true });
  if (mode === 'gated') {
    return defineQuery({ ...baseDef, authorize: async () => true });
  }
  return defineQuery({
    ...baseDef,
    authorize: async () => true,
    async runMany(_ctx, list) {
      return list.map(() => ({
        items: [{ id: 'doc', status: getStatus(), deleted_at: null }],
      }));
    },
  });
}

function createRaceCaller(
  mode: RaceMode,
  db: SqlClient,
  query: ReturnType<typeof makeRaceQuery>,
  nextCheckpoint: () => string
) {
  const cache = createSharedQueryCache();
  return async () => {
    const deps = {
      db,
      registry: { publicContent: query },
      auth: {
        actorId: 'alice',
        deviceId: 'd',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date(0),
      },
      nextCheckpoint,
      sharedQueryCache: cache,
    };
    const input = { name: 'publicContent', params: {} };
    if (mode !== 'grouped') return runQuery(deps, input);
    const [first] = await runGroupedQuery(deps, query, [input]);
    if (first === undefined) throw new Error('expected grouped response');
    return first;
  };
}

async function openRaceFixture(mode: RaceMode) {
  const inner = SqlClientImplEmulatesSqlite.open();
  await sqlite(syncEngineServerSchema, inner).reconcile();
  let status = 'published';
  let cp = 0;
  let now = 1_000;
  let change: (() => Promise<void>) | null = null;
  await allocateTopicPushSeqs(inner, changesTo([TOPIC]), () => now);
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    run: (stmt) => inner.run(stmt),
    prepare: (stmt) => inner.prepare(stmt),
    transaction: (fn) => inner.transaction(fn),
    query: async (stmt) => {
      if (stmt.sql.includes('sync_engine_topic_seq') && change !== null) {
        const commitChange = change;
        change = null;
        await Promise.resolve();
        await commitChange();
      }
      return inner.query(stmt);
    },
  };
  const query = makeRaceQuery(mode, () => status);
  const commitStatus = async (nextStatus: string) => {
    status = nextStatus;
    now += 1_000;
    await allocateTopicPushSeqs(inner, changesTo([TOPIC]), () => now);
  };
  return {
    createCaller: () =>
      createRaceCaller(mode, db, query, () => `cp-${String(++cp)}`),
    scheduleChange: (nextStatus: string) => {
      change = () => commitStatus(nextStatus);
    },
    resetStatus: commitStatus,
    disconnect: () => inner.disconnect(),
  };
}

test.each(['direct', 'gated', 'grouped'] as const)(
  'a change committing between reading rows and reading topic seq never caches stale rows (%s)',
  async (mode) => {
    const fixture = await openRaceFixture(mode);
    try {
      const askCold = fixture.createCaller();
      fixture.scheduleChange('withdrawn');
      await askCold();
      expect(await askCold()).toMatchObject({
        status: 'ok',
        tables: { items: [{ status: 'withdrawn' }] },
      });

      await fixture.resetStatus('published');
      const askAfterSeqLearned = fixture.createCaller();
      await askAfterSeqLearned();
      fixture.scheduleChange('withdrawn-again');
      await askAfterSeqLearned();
      expect(await askAfterSeqLearned()).toMatchObject({
        status: 'ok',
        tables: { items: [{ status: 'withdrawn-again' }] },
      });
    } finally {
      await fixture.disconnect();
    }
  }
);
