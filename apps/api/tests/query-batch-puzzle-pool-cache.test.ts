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
import sql, { bulk } from '@platform/sql-shared/sql';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { noRooms } from './mounted-api.fixture';
import {
  countingSqlClient,
  createMetrics,
  DEVICE_ID,
  NOW_ISO,
  OTHER_USER_ID,
  parseQueryResponseBody,
  type QueryMetrics,
  resetMetrics,
  SESSION_TOKEN,
  SIGNED_IN_ID,
  SPACE_ID,
  seedCoalesceUsers,
} from './query-batch-read-coalescing.fixture';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-puzzle-pool-cache-')),
});

afterAll(async () => {
  await pg.stop();
});

async function migrateAndSeedOverflowPool(): Promise<void> {
  const setup = await openRequestDb(pg.url, appPostgresDbScope(), {
    now: () => Date.parse(NOW_ISO),
    connections: 1,
  });
  try {
    if (setup.kind !== 'postgres') throw new Error('expected postgres db');
    await migrateHarnessPostgres({
      sqlClient: setup.sqlClient,
      pool: setup.pool,
      now: () => Date.parse(NOW_ISO),
    });
    await seedCoalesceUsers(setup.sqlClient);
    const poolDef = APP.queries['chessPuzzlePool'];
    const bandLimit =
      poolDef !== undefined && 'limit' in poolDef && poolDef.limit !== undefined
        ? poolDef.limit
        : 1500;
    const indices = Array.from({ length: bandLimit + 5 }, (_, i) => i);
    for (let offset = 0; offset < indices.length; offset += 250) {
      const slice = indices.slice(offset, offset + 250);
      await setup.sqlClient.run(sql`
        INSERT INTO chess_puzzles (
          id, created_at, updated_at, fen, moves, rating, rating_deviation,
          popularity, nb_plays, themes, game_url, opening_tags, position_key, deleted_at
        )
        VALUES ${bulk(
          slice.map((i) => [
            `pool_cache_puz_${String(i).padStart(4, '0')}`,
            NOW_ISO,
            NOW_ISO,
            '8/8/8/8/8/8/8/8 w - - 0 1',
            'e2e4',
            1200 + (i % 400),
            75,
            90,
            500,
            '["mate"]',
            '',
            '[]',
            `pool_cache_pos_${String(i)}`,
            null,
          ])
        )}
        ON CONFLICT (id) DO NOTHING
      `);
    }
  } finally {
    await setup.sqlClient.disconnect();
  }
}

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

async function measureBatch(
  server: Awaited<ReturnType<typeof bootServer>>,
  metrics: QueryMetrics,
  queries: readonly {
    readonly name: string;
    readonly params: Record<string, unknown>;
    readonly lastHash?: string;
  }[]
) {
  resetMetrics(metrics);
  const res = await server.request('https://api.example.test/api/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': DEVICE_ID,
      authorization: `Bearer ${SESSION_TOKEN}`,
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries }),
  });
  expect(res.status).toBe(200);
  const body = parseQueryResponseBody(await res.json());
  return {
    responses: body.responses,
    statuses: body.responses.map((r) => r['status']),
    waves: metrics.waves,
    statements: [...metrics.statements],
  };
}

const PUZZLE_POOL_ITEMS = [
  {
    name: 'chessPuzzlePool',
    params: { ratingMin: 800, ratingMax: 1199, namespace: '' },
  },
  {
    name: 'chessPuzzlePool',
    params: { ratingMin: 1200, ratingMax: 1599, namespace: '' },
  },
  {
    name: 'chessPuzzlePool',
    params: { ratingMin: 1600, ratingMax: 1999, namespace: '' },
  },
  { name: 'chessPuzzleNearest', params: { rating: 1400, namespace: '' } },
] as const;

const FULL_MULTIPLAYER_BATCH = [
  ...APP.sessionQueries.map((name) => ({ name, params: {} })),
  { name: 'matchRecord', params: { userId: SIGNED_IN_ID } },
  { name: 'matchActivity', params: { userId: SIGNED_IN_ID } },
  { name: 'matchLeaderboard', params: { userId: SIGNED_IN_ID } },
  { name: 'billingSummary', params: {} },
  { name: 'userProfileView', params: { userId: SIGNED_IN_ID } },
  { name: 'userActivityFeed', params: { userId: SIGNED_IN_ID } },
  { name: 'recommendedFriends', params: {} },
  { name: 'profilesByIds', params: { ids: [OTHER_USER_ID] } },
  { name: 'spaceByLink', params: { spaceId: SPACE_ID } },
  { name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } },
  ...PUZZLE_POOL_ITEMS,
  { name: 'matchmakingStats', params: {} },
] as const;

await migrateAndSeedOverflowPool();

test('populated chessPuzzlePool batches stay within 4 statements and hit sharedQueryCache with zero chess_puzzles scans', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await measureBatch(server, metrics, [{ name: 'ownUser', params: {} }]);

  const coldFull = await measureBatch(server, metrics, FULL_MULTIPLAYER_BATCH);
  expect(coldFull.responses).toHaveLength(FULL_MULTIPLAYER_BATCH.length);
  expect(coldFull.waves).toBe(1);
  expect(coldFull.statements.length).toBeLessThanOrEqual(4);

  const spacePuzzlesBatch = [
    { name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } },
    ...PUZZLE_POOL_ITEMS,
  ] as const;
  const second = await measureBatch(server, metrics, spacePuzzlesBatch);
  expect(second.statuses).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  expect(second.waves).toBe(1);
  expect(second.statements.length).toBeLessThanOrEqual(2);
  expect(second.statements.some((stmt) => stmt.includes('chess_puzzles'))).toBe(
    false
  );

  const hashedPuzzles = spacePuzzlesBatch.map((item, idx) => {
    const hash = second.responses[idx]?.['hash'];
    return idx >= 1 && typeof hash === 'string'
      ? { ...item, lastHash: hash }
      : item;
  });
  const notModified = await measureBatch(server, metrics, hashedPuzzles);
  expect(notModified.statuses).toEqual([
    'ok',
    'not_modified',
    'not_modified',
    'not_modified',
    'not_modified',
  ]);
  expect(
    notModified.statements.some((stmt) => stmt.includes('chess_puzzles'))
  ).toBe(false);

  const warmFull = await measureBatch(server, metrics, FULL_MULTIPLAYER_BATCH);
  expect(warmFull.waves).toBe(1);
  expect(warmFull.statements.length).toBeLessThanOrEqual(4);
  expect(
    warmFull.statements.some((stmt) => stmt.includes('chess_puzzles'))
  ).toBe(false);
});

test('cold puzzle-only batch balances chessPuzzlePool scans across lanes and caches on the first request', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await measureBatch(server, metrics, [{ name: 'ownUser', params: {} }]);

  const coldPoolOnly = await measureBatch(server, metrics, PUZZLE_POOL_ITEMS);
  expect(coldPoolOnly.statuses).toEqual(['ok', 'ok', 'ok', 'ok']);
  expect(coldPoolOnly.waves).toBe(1);
  expect(coldPoolOnly.statements).toHaveLength(2);
  expect(
    coldPoolOnly.statements.every((stmt) => stmt.includes('chess_puzzles'))
  ).toBe(true);

  const hashedPoolOnly = PUZZLE_POOL_ITEMS.map((item, idx) => {
    const hash = coldPoolOnly.responses[idx]?.['hash'];
    return typeof hash === 'string' ? { ...item, lastHash: hash } : item;
  });
  const secondPoolOnly = await measureBatch(server, metrics, hashedPoolOnly);
  expect(secondPoolOnly.statuses).toEqual([
    'not_modified',
    'not_modified',
    'not_modified',
    'not_modified',
  ]);
  expect(secondPoolOnly.waves).toBe(1);
  expect(secondPoolOnly.statements).toHaveLength(1);
  expect(
    secondPoolOnly.statements.some((stmt) => stmt.includes('chess_puzzles'))
  ).toBe(false);
});
