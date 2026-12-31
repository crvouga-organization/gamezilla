import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { SyncSqlVariables } from '@platform/sync-engine-server/resolve-request-sql';
import { createSharedQueryCache } from '@platform/sync-engine-server/run-query';
import type { SyncAppAuth } from '@platform/sync-engine-server/sync-app-auth';
import {
  mountQueryRoutes,
  type QueryBatchDbWrapOptions,
} from '@platform/sync-engine-server/sync-app-query-routes';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { Hono } from 'hono';
import * as z from 'zod';
import { openGamesDb } from './result-query-fixture';

async function yieldMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function wrapWaveCounter(inner: SqlClient) {
  let inFlight = 0;
  let waves = 0;
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: async (q) => {
      if (inFlight === 0) waves += 1;
      inFlight += 1;
      await yieldMicrotasks();
      const rows = await inner.query(q);
      inFlight -= 1;
      return rows;
    },
    run: (q) => inner.run(q),
    prepare: (q) => inner.prepare(q),
    transaction: (fn, mode) => inner.transaction(fn, mode),
  };
  return {
    db,
    getWaves: () => waves,
    resetWaves: () => {
      waves = 0;
    },
  };
}

const actorResponseSchema = z.object({
  responses: z.array(
    z.object({
      tables: z
        .object({
          games: z.array(z.object({ actor: z.string().optional() })).optional(),
        })
        .optional(),
    })
  ),
});

const actorEcho = defineQuery({
  hydrates: ['games'],
  name: 'actorEcho',
  limit: 1,
  async run(ctx) {
    if (ctx.env.actorId === 'crash-hint') {
      throw new Error('speculative crash must not leak');
    }
    const rows = await ctx.db.query(sql`SELECT id FROM games`);
    return {
      games: rows.map((row) => ({ ...row, actor: ctx.env.actorId })),
    };
  },
});

const ALICE_AUTH: SyncAppAuth = {
  actorId: 'alice',
  deviceId: 'dev-1',
  accountId: 'alice',
  isAnon: false,
};

async function openAuthHintHarness() {
  const rawDb = await openGamesDb();
  await rawDb.run(sql`INSERT INTO games (id) VALUES (${'g-1'})`);
  const tracker = wrapWaveCounter(rawDb);
  const truncated: string[] = [];
  const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  const state: {
    auth: SyncAppAuth | AuthErrorBody;
    hint: SyncAppAuth | undefined;
  } = { auth: ALICE_AUTH, hint: ALICE_AUTH };
  const app = createSyncApp({
    resolveAuth: async (_req, sqlClient) => {
      await sqlClient?.query(
        sql<{ readonly id: string }>`SELECT id FROM games`
      );
      return state.auth;
    },
    resolveAuthHint: () => state.hint,
    getSql: () => tracker.db,
    queries: queryRegistry([actorEcho]),
    mutations: mutationRegistry([]),
    onQueryTruncated: (clip) => truncated.push(clip.queryName),
    now: time.clock.now,
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
  const post = () =>
    app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name: 'actorEcho', params: {} }] }),
    });
  return { rawDb, tracker, state, truncated, post };
}

test('POST /query with warm resolveAuthHint overlaps read-only queries with resolveAuth in 1 wave', async () => {
  const { rawDb, tracker, post } = await openAuthHintHarness();
  try {
    tracker.resetWaves();
    const res = await post();
    expect(res.status).toBe(200);
    expect(tracker.getWaves()).toBe(1);
    const body = actorResponseSchema.parse(await res.json());
    expect(body.responses[0]?.tables?.games?.[0]?.actor).toBe('alice');
  } finally {
    await rawDb.disconnect();
  }
});

test('POST /query discards mismatched or rejected speculative reads without leaking errors or side effects', async () => {
  const { rawDb, state, truncated, post } = await openAuthHintHarness();
  try {
    state.hint = {
      actorId: 'crash-hint',
      deviceId: 'dev-1',
      accountId: 'crash-hint',
      isAnon: false,
    };
    state.auth = {
      actorId: 'bob',
      deviceId: 'dev-1',
      accountId: 'bob',
      isAnon: false,
    };
    const mismatch = await post();
    expect(mismatch.status).toBe(200);
    const body = actorResponseSchema.parse(await mismatch.json());
    expect(body.responses[0]?.tables?.games?.[0]?.actor).toBe('bob');

    state.auth = { error: 'auth', reason: 'expired' };
    truncated.length = 0;
    const rejected = await post();
    expect(rejected.status).toBe(401);
    expect(truncated).toEqual([]);
  } finally {
    await rawDb.disconnect();
  }
});

type OverlapHarnessState = {
  allow: boolean;
  groupedRuns: number;
  singleReads: number;
};

function buildOverlapQueries(state: OverlapHarnessState) {
  const gatedEntity = defineQuery({
    hydrates: ['games'],
    name: 'gatedEntity',
    limit: 1,
    sharedCacheTopic: 'topic:shared-auth',
    async authorize(ctx) {
      await ctx.db.query(sql`SELECT id FROM games`);
      return state.allow;
    },
    async run(ctx) {
      state.singleReads += 1;
      if (!state.allow)
        throw new Error('denied speculative read must not leak');
      return { games: await ctx.db.query(sql`SELECT id FROM games`) };
    },
  });
  const gatedGrouped = defineQuery({
    hydrates: ['games'],
    name: 'gatedGrouped',
    params: z.object({ tag: z.string() }),
    async authorize(ctx) {
      await ctx.db.query(sql`SELECT id FROM games`);
      return state.allow;
    },
    async runMany(ctx, list) {
      state.groupedRuns += 1;
      if (!state.allow) throw new Error('denied grouped read must not leak');
      const rows = await ctx.db.query(sql`SELECT id FROM games`);
      return list.map(() => ({ games: rows }));
    },
    async run(ctx) {
      return { games: await ctx.db.query(sql`SELECT id FROM games`) };
    },
  });
  const gatedResult = defineQuery({
    name: 'gatedResult',
    result: z.number(),
    sources: ['games'],
  });
  const gatedResultRunner = implementQuery(gatedResult, {
    singleStatement: true,
    async authorize(ctx) {
      await ctx.db.query(sql`SELECT id FROM games`);
      return state.allow;
    },
    async run(ctx) {
      if (!state.allow) throw new Error('denied result read must not leak');
      const rows = await ctx.db.query(sql`SELECT id FROM games`);
      return rows.length;
    },
  });
  return {
    queries: queryRegistry([gatedEntity, gatedGrouped, gatedResult]),
    runners: resultRunnerRegistry([gatedResultRunner]),
  };
}

async function openAuthorizedOverlapHarness() {
  const rawDb = await openGamesDb();
  await rawDb.run(sql`INSERT INTO games (id) VALUES (${'g-1'})`);
  await rawDb.run(sql`
    CREATE TABLE IF NOT EXISTS sync_engine_topic_seq (
      id TEXT PRIMARY KEY,
      n INTEGER NOT NULL,
      deleted_at TEXT
    )
  `);
  await rawDb.run(sql`
    INSERT INTO sync_engine_topic_seq (id, n) VALUES (${'topic:shared-auth'}, ${1})
  `);
  const tracker = wrapWaveCounter(rawDb);
  const cache = createSharedQueryCache();
  const state: OverlapHarnessState = {
    allow: true,
    groupedRuns: 0,
    singleReads: 0,
  };
  const truncated: string[] = [];
  const { queries, runners } = buildOverlapQueries(state);
  const wrapCalls: (QueryBatchDbWrapOptions | undefined)[] = [];
  const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  const app = new Hono<{ Variables: SyncSqlVariables }>();
  mountQueryRoutes(app, {
    resolveAuth: async () => ALICE_AUTH,
    resolveAuthHint: () => ALICE_AUTH,
    getSql: () => tracker.db,
    queries,
    runners,
    sharedQueryCache: cache,
    onQueryTruncated: (clip) => truncated.push(clip.queryName),
    wrapQueryBatchDb: (db, options) => {
      wrapCalls.push(options);
      return db;
    },
    now: time.clock.now,
    nextCheckpoint: () => '1',
  });
  const postBatch = (items: readonly { name: string; params: unknown }[]) =>
    app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: items }),
    });
  return { rawDb, tracker, cache, state, truncated, wrapCalls, postBatch };
}

test('authorized entity, grouped, and singleStatement result queries overlap read-only SQL with authorize in 1 wave and stay silent on denial or warm cache', async () => {
  const { rawDb, tracker, cache, state, truncated, wrapCalls, postBatch } =
    await openAuthorizedOverlapHarness();
  try {
    tracker.resetWaves();
    const okRes = await postBatch([
      { name: 'gatedEntity', params: {} },
      { name: 'gatedGrouped', params: { tag: 'a' } },
      { name: 'gatedGrouped', params: { tag: 'b' } },
      { name: 'gatedResult', params: {} },
    ]);
    expect(okRes.status).toBe(200);
    expect(tracker.getWaves()).toBe(1);
    expect(state.groupedRuns).toBe(1);
    expect(state.singleReads).toBe(1);
    expect(wrapCalls[0]).toEqual({ batchSize: 4 });

    tracker.resetWaves();
    const fillRes = await postBatch([{ name: 'gatedEntity', params: {} }]);
    expect(fillRes.status).toBe(200);
    expect(tracker.getWaves()).toBe(1);
    expect(state.singleReads).toBe(2);

    tracker.resetWaves();
    const warmRes = await postBatch([{ name: 'gatedEntity', params: {} }]);
    expect(warmRes.status).toBe(200);
    expect(tracker.getWaves()).toBe(1);
    expect(state.singleReads).toBe(2);

    state.allow = false;
    cache.clear();
    truncated.length = 0;
    const deniedRes = await postBatch([
      { name: 'gatedEntity', params: {} },
      { name: 'gatedGrouped', params: { tag: 'a' } },
      { name: 'gatedResult', params: {} },
    ]);
    expect(deniedRes.status).toBe(200);
    const deniedBody = z
      .object({ responses: z.array(z.object({ status: z.string() })) })
      .parse(await deniedRes.json());
    expect(deniedBody.responses.map((r) => r.status)).toEqual([
      'denied',
      'denied',
      'denied',
    ]);
    expect(truncated).toEqual([]);
    expect(cache.get('default\0gatedEntity\0{}')).toBeUndefined();
  } finally {
    await rawDb.disconnect();
  }
});

const composedProbeQuery = defineQuery({
  name: 'composedProbe',
  params: z.object({}).strict(),
  sampleParams: {},
  sources: ['games'],
  result: z.object({ ok: z.boolean() }),
});

async function openComposedOverlapHarness() {
  const rawDb = await openGamesDb();
  const time = createHarnessClock({ startMs: 1_000 });
  const slowReadRelease = Promise.withResolvers<void>();
  const state = {
    composedStartedWhileSlowReadPending: false,
    slowReadFinished: false,
  };
  const slowEntity = defineQuery({
    hydrates: ['games'],
    name: 'slowEntity',
    limit: 1,
    async run(ctx) {
      await slowReadRelease.promise;
      state.slowReadFinished = true;
      return { games: await ctx.db.query(sql`SELECT id FROM games`) };
    },
  });
  const composedRunner = implementQuery(composedProbeQuery, {
    async compose(ctx) {
      state.composedStartedWhileSlowReadPending = !state.slowReadFinished;
      await ctx.db.query(sql`SELECT id FROM games`);
      return { ok: true };
    },
  });
  const auth: SyncAppAuth = {
    actorId: 'alice',
    deviceId: 'dev-1',
    accountId: 'alice',
    isAnon: false,
  };
  const app = createSyncApp({
    resolveAuth: async () => auth,
    resolveAuthHint: () => auth,
    getSql: () => rawDb,
    queries: queryRegistry([slowEntity, composedProbeQuery]),
    queryRunners: resultRunnerRegistry([composedRunner]),
    mutations: mutationRegistry([]),
    composed: {
      external: {
        invalidate: () => undefined,
        read: async (_options, load) => ({
          value: await load(),
          asOfMs: time.clock.now(),
          origin: 'provider',
        }),
      },
      timers: time.timers,
    },
    now: time.clock.now,
    createId: () => 'id-1',
    nextCheckpoint: () => '1',
  });
  return { rawDb, app, slowReadRelease, state };
}

test('finishSpeculativeBatch starts composed result queries as soon as auth verifies without waiting for slow speculative reads', async () => {
  const { rawDb, app, slowReadRelease, state } =
    await openComposedOverlapHarness();
  try {
    const responsePromise = app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        queries: [
          { name: 'slowEntity', params: {} },
          { name: 'composedProbe', params: {} },
        ],
      }),
    });
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    expect(state.composedStartedWhileSlowReadPending).toBe(true);
    slowReadRelease.resolve();
    const res = await responsePromise;
    expect(res.status).toBe(200);
    const body = z
      .object({ responses: z.array(z.object({ status: z.string() })) })
      .parse(await res.json());
    expect(body.responses.map((r) => r.status)).toEqual(['ok', 'ok']);
  } finally {
    await rawDb.disconnect();
  }
});
