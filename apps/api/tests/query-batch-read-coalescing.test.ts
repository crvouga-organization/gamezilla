import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '@product/app-root-server/create-server';
import { openRequestDb } from '@product/app-root-server/open-request-db-postgres';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { APP_AUTH_PROVIDER } from '@product/app-shell-server/app-auth-provider';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import { productServerApp } from '@product/app-shell-server/app-sub-servers-core';
import { migrateHarnessPostgres } from '@product/app-shell-server/migrate-harness-postgres';
import { APP } from '@product/app-shell-shared/app-subs';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { noRooms } from './mounted-api.fixture';
import {
  ACTOR_ID,
  countingSqlClient,
  createMetrics,
  DEVICE_ID,
  NOW_ISO,
  OTHER_DEVICE_ID,
  OTHER_USER_ID,
  parseQueryResponseBody,
  type QueryMetrics,
  resetMetrics,
  SESSION_TOKEN,
  SIGNED_IN_ID,
  SPACE_ID,
  SYNTHETIC_SESSION_TOKEN,
  seedCoalesceUsers,
  stripCheckpoint,
} from './query-batch-read-coalescing.fixture';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-query-coalesce-')),
});

afterAll(async () => {
  await pg.stop();
});

async function bootServer(metrics: QueryMetrics) {
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse(NOW_ISO),
  });
  let ids = 0;
  const dbScope = appPostgresDbScope();
  const env: ServerEnv = {
    clock,
    timers,
    createId: () => `id-${String(++ids)}`,
    random: () => 0.5,
    seed: 1n,
    openSqlClient: async (opts) => {
      const opened = await openRequestDb(pg.url, dbScope, {
        now: clock.now,
        connections: opts?.connections ?? 5,
        expectedReads: opts?.expectedReads,
      });
      return countingSqlClient(opened.sqlClient, metrics);
    },
    events: null,
    kv: null,
    blob: new ObjectStoreImplInMemory(),
    billing: null,
    secrets: createRecordSecretStore({
      DATABASE_URL: pg.url,
      API_URL: 'https://api.example.test',
      AUTH_SECRET: 'a'.repeat(48),
    }),
    auth: APP_AUTH_PROVIDER,
    moderation: shippedModerationRules(),
    protection: 'standard',
    serverUrl: 'https://api.example.test',
    skipDatabaseUrlPolicy: true,
    fetch: () => Promise.reject(new Error('no network in this test')),
  };
  return createServer(env, {
    app: productServerApp(APP),
    servers: composeSubServers(
      appSubServers({ billing: null, rooms: noRooms })
    ),
  });
}

async function postQuery(
  server: Awaited<ReturnType<typeof bootServer>>,
  queries: readonly {
    readonly name: string;
    readonly params: Record<string, unknown>;
  }[],
  options?: {
    readonly bearerToken?: string;
    readonly deviceId?: string;
  }
) {
  const res = await server.request('https://api.example.test/api/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': options?.deviceId ?? DEVICE_ID,
      ...(options?.bearerToken === undefined
        ? {}
        : { authorization: `Bearer ${options.bearerToken}` }),
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries }),
  });
  expect(res.status).toBe(200);
  return parseQueryResponseBody(await res.json());
}

async function migrateAndSeed(): Promise<void> {
  const setup = await openRequestDb(pg.url, appPostgresDbScope(), {
    now: () => Date.parse(NOW_ISO),
    connections: 1,
  });
  try {
    if (setup.kind !== 'postgres') {
      throw new Error('expected postgres request db');
    }
    await migrateHarnessPostgres({
      sqlClient: setup.sqlClient,
      pool: setup.pool,
      now: () => Date.parse(NOW_ISO),
    });
    await seedCoalesceUsers(setup.sqlClient);
  } finally {
    await setup.sqlClient.disconnect();
  }
}

const STARTUP_QUERIES = [
  ...APP.sessionQueries.map((name) => ({ name, params: {} })),
  { name: 'matchRecord', params: { userId: ACTOR_ID } },
  { name: 'matchActivity', params: { userId: ACTOR_ID } },
  { name: 'matchLeaderboard', params: { userId: ACTOR_ID } },
  { name: 'billingSummary', params: {} },
] as const;

const EXTENDED_QUERIES = [
  ...STARTUP_QUERIES,
  { name: 'userProfileView', params: { userId: ACTOR_ID } },
  { name: 'userActivityFeed', params: { userId: ACTOR_ID } },
  { name: 'recommendedFriends', params: {} },
  { name: 'puzzleContentPlatformPacks', params: { gameId: 'numberlink' } },
  { name: 'puzzleContentPublished', params: { gameId: 'numberlink' } },
  { name: 'puzzleContentOwned', params: { gameId: 'numberlink', afterId: '' } },
  {
    name: 'puzzleContentAttemptsOwned',
    params: { gameId: 'numberlink' },
  },
  { name: 'puzzleContentPackProgress', params: { gameId: 'numberlink' } },
] as const;

await migrateAndSeed();

test('startup POST /api/query coalesces Postgres reads into two database waves with identical responses and hashes', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }]);

  resetMetrics(metrics);
  const warmSingle = await postQuery(server, [
    { name: 'ownProfile', params: {} },
  ]);
  expect(warmSingle.responses[0]?.['status']).toBe('ok');
  expect(metrics.waves).toBe(1);
  expect(metrics.statements).toHaveLength(1);

  resetMetrics(metrics);
  const batched = await postQuery(server, STARTUP_QUERIES);
  const batchedStatements = [...metrics.statements];
  const startupWaves = metrics.waves;
  const startupMaxWaveStatements = metrics.maxWaveStatements;

  const singleResponses: Record<string, unknown>[] = [];
  for (const item of STARTUP_QUERIES) {
    const single = await postQuery(server, [item]);
    const first = single.responses[0];
    expect(first).toBeDefined();
    if (first !== undefined) singleResponses.push(first);
  }

  expect(batched.responses).toHaveLength(STARTUP_QUERIES.length);
  expect(batched.responses.map(stripCheckpoint)).toEqual(
    singleResponses.map(stripCheckpoint)
  );
  expect(startupWaves).toBe(1);
  expect(startupMaxWaveStatements).toBeLessThanOrEqual(3);
  expect(batchedStatements.length).toBeLessThanOrEqual(3);
  expect(
    batchedStatements.some((stmt) =>
      stmt.startsWith('WITH _b0 AS MATERIALIZED')
    )
  ).toBe(true);

  resetMetrics(metrics);
  const extended = await postQuery(server, EXTENDED_QUERIES);
  expect(extended.responses).toHaveLength(EXTENDED_QUERIES.length);
  expect(
    extended.responses.slice(-5).every((entry) => entry['status'] === 'ok')
  ).toBe(true);
  expect(metrics.waves).toBe(1);
  expect(metrics.statements.length).toBeLessThanOrEqual(6);
});

async function measureSignedInBatch(
  server: Awaited<ReturnType<typeof bootServer>>,
  metrics: QueryMetrics,
  queries: readonly {
    readonly name: string;
    readonly params: Record<string, unknown>;
  }[]
) {
  resetMetrics(metrics);
  const body = await postQuery(server, queries, { bearerToken: SESSION_TOKEN });
  return {
    responses: body.responses,
    statuses: body.responses.map((r) => r['status']),
    waves: metrics.waves,
    maxWaveStatements: metrics.maxWaveStatements,
    statements: [...metrics.statements],
  };
}

async function verifyContentAndSpaceBatches(
  server: Awaited<ReturnType<typeof bootServer>>,
  metrics: QueryMetrics
): Promise<void> {
  const contentBatch = [
    { name: 'puzzleContentEditions', params: { ids: ['ed-1'] } },
    { name: 'puzzleContentPackItems', params: { revisionId: 'rev-1' } },
  ] as const;
  const contentCold = await measureSignedInBatch(server, metrics, contentBatch);
  expect(contentCold.statuses).toEqual(['ok', 'ok']);
  expect(contentCold.waves).toBe(1);
  expect(contentCold.maxWaveStatements).toBeLessThanOrEqual(2);
  expect(contentCold.statements.length).toBeLessThanOrEqual(2);
  const contentFill = await measureSignedInBatch(server, metrics, contentBatch);
  expect(contentFill.statuses).toEqual(['ok', 'ok']);
  expect(contentFill.waves).toBe(1);
  const contentWarm = await measureSignedInBatch(server, metrics, contentBatch);
  expect(contentWarm.statuses).toEqual(['ok', 'ok']);
  expect(contentWarm.waves).toBe(1);
  expect(contentWarm.statements).toHaveLength(1);

  const spaceBatch = [
    ...STARTUP_QUERIES,
    { name: 'spaceByLink', params: { spaceId: 'space-coalesce-1' } },
    { name: 'chessMultiplayerSpace', params: { spaceId: 'space-coalesce-1' } },
  ] as const;
  const spaceLoaded = await measureSignedInBatch(server, metrics, spaceBatch);
  expect(spaceLoaded.statuses.slice(-2)).toEqual(['ok', 'ok']);
  expect(spaceLoaded.waves).toBe(1);

  const deniedSpace = await postQuery(server, [
    { name: 'chessMultiplayerSpace', params: { spaceId: 'space-coalesce-1' } },
  ]);
  expect(deniedSpace.responses[0]?.['status']).toBe('denied');
}

test('signed-in POST /api/query coalesces Wave-1 auth/prefetch and serves social, puzzle pool, and puzzle content batches in 1 wave', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], {
    bearerToken: SESSION_TOKEN,
  });

  const rec = await measureSignedInBatch(server, metrics, [
    { name: 'recommendedFriends', params: { limit: 8 } },
  ]);
  expect(rec.statuses).toEqual(['ok']);
  expect(rec.waves).toBe(1);
  expect(rec.statements).toHaveLength(1);
  expect(rec.statements[0]?.startsWith('WITH _b0 AS MATERIALIZED')).toBe(true);

  const otherSocial = await measureSignedInBatch(server, metrics, [
    { name: 'userProfileView', params: { userId: OTHER_USER_ID } },
    { name: 'userActivityFeed', params: { userId: OTHER_USER_ID } },
    { name: 'userFriendsList', params: { userId: OTHER_USER_ID } },
  ]);
  expect(otherSocial.statuses).toEqual(['ok', 'ok', 'ok']);
  expect(otherSocial.waves).toBe(1);
  expect(otherSocial.maxWaveStatements).toBeLessThanOrEqual(2);
  expect(otherSocial.statements.length).toBeLessThanOrEqual(2);

  const puzzlePoolBatch = [
    {
      name: 'chessPuzzlePool',
      params: { ratingMin: 1200, ratingMax: 1599, namespace: '' },
    },
    { name: 'chessPuzzleNearest', params: { rating: 1400, namespace: '' } },
  ] as const;
  const poolCold = await measureSignedInBatch(server, metrics, puzzlePoolBatch);
  expect(poolCold.statuses).toEqual(['ok', 'ok']);
  expect(poolCold.waves).toBe(1);
  expect(poolCold.maxWaveStatements).toBeLessThanOrEqual(2);
  const poolFill = await measureSignedInBatch(server, metrics, puzzlePoolBatch);
  expect(poolFill.statuses).toEqual(['ok', 'ok']);
  expect(poolFill.waves).toBe(1);
  const poolWarm = await measureSignedInBatch(server, metrics, puzzlePoolBatch);
  expect(poolWarm.statuses).toEqual(['ok', 'ok']);
  expect(poolWarm.waves).toBe(1);
  expect(poolWarm.statements).toHaveLength(1);

  await verifyContentAndSpaceBatches(server, metrics);
});

test('cold boot POST /api/query shares materialized client_config without rereading it', async () => {
  const warmupMetrics = createMetrics();
  const warmupServer = await bootServer(warmupMetrics);
  await postQuery(warmupServer, [{ name: 'ownUser', params: {} }]);

  const coldMetrics = createMetrics();
  const coldServer = await bootServer(coldMetrics);
  const res = await postQuery(coldServer, [
    { name: 'clientConfig', params: {} },
    { name: 'puzzleContentPlatformPacks', params: { gameId: 'chess' } },
    { name: 'puzzleContentPublished', params: { gameId: 'chess' } },
  ]);
  expect(res.responses).toHaveLength(3);
  expect(res.responses.every((item) => item['status'] === 'ok')).toBe(true);
  const clientConfigReads = coldMetrics.statements.filter((stmt) =>
    stmt.includes('client_config')
  );
  expect(clientConfigReads).toHaveLength(1);
});

test('signed-in synthetic sessions coalesce population ownership in Wave 1 and still fence stale devices', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], {
    bearerToken: SESSION_TOKEN,
  });

  resetMetrics(metrics);
  const syntheticRes = await postQuery(
    server,
    [{ name: 'ownProfile', params: {} }],
    { bearerToken: SYNTHETIC_SESSION_TOKEN, deviceId: DEVICE_ID }
  );
  expect(syntheticRes.responses.map((r) => r['status'])).toEqual(['ok']);
  expect(metrics.waves).toBe(2);
  expect(metrics.statements).toHaveLength(2);
  expect(metrics.statements[0]).toContain('population_users');

  resetMetrics(metrics);
  const syntheticWarmRes = await postQuery(
    server,
    [{ name: 'ownProfile', params: {} }],
    { bearerToken: SYNTHETIC_SESSION_TOKEN, deviceId: DEVICE_ID }
  );
  expect(syntheticWarmRes.responses.map((r) => r['status'])).toEqual(['ok']);
  expect(metrics.waves).toBe(1);
  expect(metrics.statements).toHaveLength(1);
  expect(metrics.statements[0]).toContain('FROM population_users');
  expect(metrics.statements[0]).not.toContain('FROM population_users pu');

  const wrongDeviceRes = await server.request(
    'https://api.example.test/api/query',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': OTHER_DEVICE_ID,
        authorization: `Bearer ${SYNTHETIC_SESSION_TOKEN}`,
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name: 'ownProfile', params: {} }] }),
    }
  );
  expect(wrongDeviceRes.status).toBe(401);
});

function expectPopulatedSpaceAndPuzzles(
  responses: readonly Record<string, unknown>[]
): void {
  expect(responses[0]).toMatchObject({
    status: 'ok',
    tables: {
      chess_multiplayer_players: [expect.objectContaining({ id: 'cp-1' })],
      chess_multiplayer_games: [expect.objectContaining({ id: 'cg-1' })],
    },
  });
  expect(responses[3]).toMatchObject({
    status: 'ok',
    tables: {
      puzzle_content_documents: [expect.objectContaining({ id: 'doc-own-1' })],
      puzzle_content_drafts: [expect.objectContaining({ id: 'draft-own-1' })],
      puzzle_content_revisions: [expect.objectContaining({ id: 'rev-own-1' })],
      puzzle_content_publications: [
        expect.objectContaining({ id: 'doc-own-1' }),
      ],
    },
  });
  expect(responses[4]).toMatchObject({
    status: 'ok',
    tables: {
      puzzle_content_attempts: [expect.objectContaining({ id: 'att-own-1' })],
      puzzle_content_positions: [expect.objectContaining({ id: 'pos-own-1' })],
      puzzle_content_revisions: [expect.objectContaining({ id: 'rev-own-1' })],
    },
  });
}

test('non-self match profiles, space snapshots, and populated puzzle loads stay within 2 DB waves', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], {
    bearerToken: SESSION_TOKEN,
  });

  const otherProfileBatch = await measureSignedInBatch(server, metrics, [
    { name: 'matchRecord', params: { userId: OTHER_USER_ID } },
    { name: 'matchActivity', params: { userId: OTHER_USER_ID } },
    { name: 'matchLeaderboard', params: { userId: OTHER_USER_ID } },
    { name: 'userProfileView', params: { userId: OTHER_USER_ID } },
    { name: 'userActivityFeed', params: { userId: OTHER_USER_ID } },
  ]);
  expect(otherProfileBatch.statuses).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  expect(otherProfileBatch.waves).toBe(1);
  expect(otherProfileBatch.maxWaveStatements).toBeLessThanOrEqual(2);
  expect(
    otherProfileBatch.statements.some((stmt) =>
      stmt.includes('FROM population_users')
    )
  ).toBe(false);

  const spaceRefreshBatch = await measureSignedInBatch(server, metrics, [
    { name: 'mySpaces', params: {} },
    { name: 'mySpaceUsers', params: {} },
    { name: 'spaceByLink', params: { spaceId: SPACE_ID } },
    { name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } },
  ]);
  expect(spaceRefreshBatch.statuses).toEqual(['ok', 'ok', 'ok', 'ok']);
  expect(spaceRefreshBatch.waves).toBe(1);
  expect(spaceRefreshBatch.maxWaveStatements).toBeLessThanOrEqual(2);

  const spaceAndPuzzlesBatch = await measureSignedInBatch(server, metrics, [
    { name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } },
    { name: 'puzzleContentPlatformPacks', params: { gameId: 'chess' } },
    { name: 'puzzleContentPublished', params: { gameId: 'chess' } },
    { name: 'puzzleContentOwned', params: { gameId: 'chess', afterId: '' } },
    { name: 'puzzleContentAttemptsOwned', params: { gameId: 'chess' } },
    { name: 'puzzleContentPackProgress', params: { gameId: 'chess' } },
  ]);
  expect(spaceAndPuzzlesBatch.statuses).toEqual([
    'ok',
    'ok',
    'ok',
    'ok',
    'ok',
    'ok',
  ]);
  expect(spaceAndPuzzlesBatch.waves).toBe(1);
  expectPopulatedSpaceAndPuzzles(spaceAndPuzzlesBatch.responses);

  const deniedSpace = await postQuery(
    server,
    [{ name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } }],
    { bearerToken: SYNTHETIC_SESSION_TOKEN, deviceId: DEVICE_ID }
  );
  expect(deniedSpace.responses.map((r) => r['status'])).toEqual(['denied']);
});

test('POST /api/identity/refresh warms authHint with authenticatedAtMs so first signed-in startup query finishes in 1 wave without population_users join', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }]);

  const refreshRes = await server.request(
    'https://api.example.test/api/identity/refresh',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': DEVICE_ID,
        authorization: `Bearer ${SESSION_TOKEN}`,
      },
      body: JSON.stringify({ device: {} }),
    }
  );
  expect(refreshRes.status).toBe(200);

  const signedInStartup = [
    ...APP.sessionQueries.map((name) => ({ name, params: {} })),
    { name: 'matchRecord', params: { userId: SIGNED_IN_ID } },
    { name: 'matchActivity', params: { userId: SIGNED_IN_ID } },
    { name: 'matchLeaderboard', params: { userId: SIGNED_IN_ID } },
    { name: 'billingSummary', params: {} },
  ] as const;

  const startup = await measureSignedInBatch(server, metrics, signedInStartup);
  expect(startup.responses).toHaveLength(signedInStartup.length);
  expect(startup.statuses.slice(0, -1).every((s) => s === 'ok')).toBe(true);
  expect(startup.waves).toBe(1);
  expect(startup.maxWaveStatements).toBeLessThanOrEqual(3);
  expect(startup.statements.length).toBeLessThanOrEqual(3);
  expect(
    startup.statements.some((stmt) => stmt.includes('FROM population_users'))
  ).toBe(false);
});
