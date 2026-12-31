import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  getRequestReadScope,
  requestReadSharing,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { operationOutcomeQuery } from '@platform/sync-engine-results-shared/operation-query';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { createExternalReads } from '@platform/sync-engine-server/external-reads';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { withFrameworkRunners } from '@platform/sync-engine-server/operation-query-runner';
import {
  createSharedQueryCache,
  runQuery,
} from '@platform/sync-engine-server/run-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { openGamesDb } from './result-query-fixture';

async function yieldMicrotasks(steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await Promise.resolve();
  }
}

function wrapWaveCounter(inner: SqlClient): {
  readonly db: Pick<SqlClient, 'query'>;
  readonly getWaves: () => number;
  readonly resetWaves: () => void;
} {
  let inFlight = 0;
  let waves = 0;
  return {
    db: {
      query: async (q) => {
        if (inFlight === 0) waves += 1;
        inFlight += 1;
        await yieldMicrotasks(2);
        const rows = await inner.query(q);
        inFlight -= 1;
        return rows;
      },
    },
    getWaves: () => waves,
    resetWaves: () => {
      waves = 0;
    },
  };
}

test('runQuery pipelines authorize and sharedCacheTopic topic-seq check in a single wave on cache hit', async () => {
  const TOPIC = 'topic:shared-fast';
  let runCalls = 0;
  const sharedDef = defineQuery({
    hydrates: ['games'],
    name: 'sharedFast',
    sharedCacheTopic: TOPIC,
    authorize: async (ctx) => {
      await ctx.db.query(sql`SELECT id FROM games`);
      return true;
    },
    async run(ctx) {
      runCalls += 1;
      return {
        games: await ctx.db.query(sql`SELECT id FROM games`),
      };
    },
  });

  const rawDb = await openGamesDb();
  try {
    await rawDb.run(sql`
      CREATE TABLE IF NOT EXISTS sync_engine_topic_seq (
        id TEXT PRIMARY KEY,
        n INTEGER NOT NULL,
        deleted_at TEXT
      )
    `);
    await rawDb.run(sql`
      INSERT INTO sync_engine_topic_seq (id, n) VALUES (${TOPIC}, ${7})
    `);
    const tracker = wrapWaveCounter(rawDb);
    const deps = {
      db: tracker.db,
      registry: queryRegistry([sharedDef]),
      auth: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date('2026-12-09T00:00:00.000Z'),
      },
      nextCheckpoint: () => '1',
      sharedQueryCache: createSharedQueryCache(),
    };

    await runQuery(deps, { name: 'sharedFast', params: {} });
    await runQuery(deps, { name: 'sharedFast', params: {} });
    expect(runCalls).toBe(2);

    tracker.resetWaves();
    const res = await runQuery(deps, { name: 'sharedFast', params: {} });
    expect(res.status).toBe('ok');
    expect(runCalls).toBe(2);
    expect(tracker.getWaves()).toBe(1);
  } finally {
    await rawDb.disconnect();
  }
});

test('operationOutcome runner declares singleStatement to avoid snapshot transaction round-trips', () => {
  const runners = withFrameworkRunners({});
  const runner = runners[operationOutcomeQuery.name];
  expect(runner).toBeDefined();
  expect(
    runner !== undefined &&
      'singleStatement' in runner &&
      runner.singleStatement
  ).toBe(true);
});

const entitySlow = defineQuery({
  hydrates: ['games'],
  name: 'entitySlow',
  async run(ctx) {
    return {
      games: await ctx.db.query(sql`SELECT id FROM games`),
    };
  },
});

const composedPeer = defineQuery({
  name: 'composedPeer',
  result: z.number(),
  sources: ['external:peer'],
});

function buildConcurrentBatchApp(
  db: SqlClient,
  track: (run: () => Promise<void>) => Promise<void>
) {
  const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => db,
    queries: queryRegistry([entitySlow, composedPeer]),
    queryRunners: resultRunnerRegistry([
      implementQuery(composedPeer, {
        async compose({ external }) {
          await track(() => yieldMicrotasks(4));
          const read = await external.read(
            {
              key: 'peer',
              result: z.number(),
              maxAgeMs: 1_000,
              timeoutMs: 500,
            },
            async () => 42
          );
          return read.value;
        },
      }),
    ]),
    composed: {
      external: createExternalReads({
        now: time.clock.now,
        timers: time.timers,
      }),
      timers: time.timers,
      timeoutMs: 800,
    },
    mutations: mutationRegistry([]),
    now: time.clock.now,
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
}

test('runBatch starts composed queries concurrently with parallel queries', async () => {
  let inFlight = 0;
  let maxConcurrency = 0;
  const track = async (work: () => Promise<void>): Promise<void> => {
    inFlight += 1;
    if (inFlight > maxConcurrency) maxConcurrency = inFlight;
    await work();
    inFlight -= 1;
  };
  const db: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => {
      await track(() => yieldMicrotasks(4));
      return [];
    },
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: async (fn) => fn(db),
  };

  const app = buildConcurrentBatchApp(db, track);
  const res = await app.request('http://test/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      queries: [
        { name: 'entitySlow', params: {} },
        { name: 'composedPeer', params: {} },
      ],
    }),
  });
  expect(res.status).toBe(200);
  expect(maxConcurrency).toBe(2);
});

function buildScopeQueries(seen: Array<readonly [string, object | undefined]>) {
  const entityScopeQuery = defineQuery({
    hydrates: ['games'],
    name: 'entityScopeQuery',
    async authorize(ctx) {
      seen.push(['entity.authorize', getRequestReadScope(ctx.db)]);
      return true;
    },
    async run(ctx) {
      seen.push(['entity.run', getRequestReadScope(ctx.db)]);
      return { games: await ctx.db.query(sql`SELECT id FROM games`) };
    },
  });
  const singleResult = defineQuery({
    name: 'singleResultScope',
    result: z.number(),
    sources: ['games'],
  });
  const snapshotResult = defineQuery({
    name: 'snapshotResultScope',
    result: z.number(),
    sources: ['games'],
  });
  const runners = resultRunnerRegistry([
    implementQuery(singleResult, {
      singleStatement: true,
      async authorize(ctx) {
        seen.push(['single.authorize', getRequestReadScope(ctx.db)]);
        return true;
      },
      async run(ctx) {
        seen.push(['single.run', getRequestReadScope(ctx.db)]);
        const rows = await ctx.db.query(sql`SELECT id FROM games`);
        return rows.length;
      },
    }),
    implementQuery(snapshotResult, {
      async authorize(ctx) {
        seen.push(['snapshot.authorize', getRequestReadScope(ctx.db)]);
        return true;
      },
      async run(ctx) {
        seen.push(['snapshot.run', getRequestReadScope(ctx.db)]);
        const rows = await ctx.db.query(sql`SELECT id FROM games`);
        return rows.length;
      },
    }),
  ]);
  return {
    registry: queryRegistry([entityScopeQuery, singleResult, snapshotResult]),
    runners,
  };
}

test('runQuery preserves RequestReadScope inside entity, singleStatement, and snapshot query bodies', async () => {
  const seen: Array<readonly [string, object | undefined]> = [];
  const { registry, runners } = buildScopeQueries(seen);
  const rawDb = await openGamesDb();
  try {
    const db = withScopedRequestCache(rawDb);
    const rootScope = getRequestReadScope(db);
    expect(rootScope).toBeDefined();
    const deps = {
      db,
      registry,
      runners,
      auth: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date('2026-12-09T00:00:00.000Z'),
      },
      nextCheckpoint: () => '1',
    };
    for (const name of [
      'entityScopeQuery',
      'singleResultScope',
      'snapshotResultScope',
    ]) {
      const res = await runQuery(deps, { name, params: {} });
      expect(res.status).toBe('ok');
    }
    expect(seen.map(([label]) => label)).toEqual([
      'entity.authorize',
      'entity.run',
      'single.authorize',
      'single.run',
      'snapshot.authorize',
      'snapshot.run',
    ]);
    for (const [, scope] of seen) {
      expect(scope).toBe(rootScope);
    }
  } finally {
    await rawDb.disconnect();
  }
});

test('POST /query passes the request-scoped SqlClient and batch query names to resolveAuth', async () => {
  const rawDb = await openGamesDb();
  let authScope: object | undefined;
  let queryScope: object | undefined;
  let batchNamesAtAuth: ReadonlySet<string> | undefined;
  try {
    const scopeProbeQuery = defineQuery({
      hydrates: ['games'],
      name: 'scopeProbe',
      async run(ctx) {
        queryScope = getRequestReadScope(ctx.db);
        return { games: await ctx.db.query(sql`SELECT id FROM games`) };
      },
    });
    const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
    const app = createSyncApp({
      resolveAuth: async (_request, sqlClient) => {
        authScope =
          sqlClient === undefined ? undefined : getRequestReadScope(sqlClient);
        batchNamesAtAuth =
          sqlClient === undefined
            ? undefined
            : requestReadSharing.getBatchQueryNames(sqlClient);
        return {
          actorId: 'alice',
          deviceId: 'dev-1',
          accountId: 'alice',
          isAnon: false,
        };
      },
      getSql: () => rawDb,
      queries: queryRegistry([scopeProbeQuery]),
      mutations: mutationRegistry([]),
      now: time.clock.now,
      createId: () => 'id',
      nextCheckpoint: () => '1',
    });
    const res = await app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        queries: [{ name: 'scopeProbe', params: {} }],
      }),
    });
    expect(res.status).toBe(200);
    expect(authScope).toBeDefined();
    expect(queryScope).toBe(authScope);
    expect(batchNamesAtAuth?.has('scopeProbe')).toBe(true);
  } finally {
    await rawDb.disconnect();
  }
});

async function openPrefetchedSharedApp(topic: `system:${string}`) {
  const rawDb = await openGamesDb();
  await rawDb.run(sql`
    CREATE TABLE IF NOT EXISTS sync_engine_topic_seq (
      id TEXT PRIMARY KEY,
      n INTEGER NOT NULL,
      deleted_at TEXT
    )
  `);
  await rawDb.run(sql`
    INSERT INTO sync_engine_topic_seq (id, n) VALUES (${topic}, ${3})
  `);
  const sharedQuery = defineQuery({
    hydrates: ['games'],
    name: 'prefetchedShared',
    sharedCacheTopic: topic,
    async run(ctx) {
      return { games: await ctx.db.query(sql`SELECT id FROM games`) };
    },
  });
  const tracker = wrapWaveCounter(rawDb);
  const wrappedDb: SqlClient = {
    connect: () => rawDb.connect(),
    disconnect: () => rawDb.disconnect(),
    query: tracker.db.query,
    run: (q) => rawDb.run(q),
    prepare: (q) => rawDb.prepare(q),
    transaction: (fn, mode) => rawDb.transaction(fn, mode),
  };
  const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  const app = createSyncApp({
    resolveAuth: async (_request, sqlClient) => {
      await sqlClient?.query(
        sql<{ readonly id: string }>`SELECT id FROM games`
      );
      return {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
      };
    },
    getSql: () => wrappedDb,
    queries: queryRegistry([sharedQuery]),
    mutations: mutationRegistry([]),
    pubsub: {
      publish: async () => undefined,
      subscribe: () => () => undefined,
      status: () => 'connected',
      onStatus: () => () => undefined,
      close: () => undefined,
    },
    now: time.clock.now,
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
  return { rawDb, tracker, app };
}

test('POST /query prefetches sharedCacheTopic seq in Wave 1 with resolveAuth (2 waves cold, 1 wave warm)', async () => {
  const { rawDb, tracker, app } = await openPrefetchedSharedApp(
    'system:prefetched-shared'
  );
  try {
    const post = () =>
      app.request('http://test/query', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        },
        body: JSON.stringify({
          queries: [{ name: 'prefetchedShared', params: {} }],
        }),
      });

    tracker.resetWaves();
    expect((await post()).status).toBe(200);
    expect(tracker.getWaves()).toBe(2);

    tracker.resetWaves();
    expect((await post()).status).toBe(200);
    expect(tracker.getWaves()).toBe(1);
  } finally {
    await rawDb.disconnect();
  }
});

test('runQuery runs a cold sharedCacheTopic miss in parallel with the topic-seq read (1 wave)', async () => {
  const TOPIC = 'system:cold-parallel';
  const rawDb = await openGamesDb();
  try {
    await rawDb.run(sql`
      CREATE TABLE IF NOT EXISTS sync_engine_topic_seq (
        id TEXT PRIMARY KEY,
        n INTEGER NOT NULL,
        deleted_at TEXT
      )
    `);
    await rawDb.run(sql`
      INSERT INTO sync_engine_topic_seq (id, n) VALUES (${TOPIC}, ${9})
    `);
    const sharedQuery = defineQuery({
      hydrates: ['games'],
      name: 'coldParallel',
      sharedCacheTopic: TOPIC,
      async run(ctx) {
        return { games: await ctx.db.query(sql`SELECT id FROM games`) };
      },
    });
    const tracker = wrapWaveCounter(rawDb);
    const deps = {
      db: tracker.db,
      registry: queryRegistry([sharedQuery]),
      auth: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date('2026-12-09T00:00:00.000Z'),
      },
      nextCheckpoint: () => '1',
      sharedQueryCache: createSharedQueryCache(),
    };
    const res = await runQuery(deps, { name: 'coldParallel', params: {} });
    expect(res.status).toBe('ok');
    expect(tracker.getWaves()).toBe(1);
  } finally {
    await rawDb.disconnect();
  }
});
