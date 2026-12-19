import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '@libs/app-root-server-ts/create-server';
import { openRequestDb } from '@libs/app-root-server-ts/open-request-db-postgres';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { APP_AUTH_PROVIDER } from '@libs/runtime-server-ts/app-auth-provider';
import { appSubServers } from '@libs/runtime-server-ts/app-sub-servers';
import { migrateHarnessPostgres } from '@libs/runtime-server-ts/migrate-harness-postgres';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { composeSubServers } from '@libs/sub-shared-ts/compose-server';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { createRecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import { noRooms } from './mounted-api.fixture';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseQueryResponseBody(value: unknown): {
  readonly responses: readonly Record<string, unknown>[];
} {
  if (!isRecord(value) || !Array.isArray(value['responses'])) {
    throw new Error('expected { responses: [...] }');
  }
  const responses: Record<string, unknown>[] = [];
  for (const item of value['responses']) {
    if (!isRecord(item)) throw new Error('expected response record');
    responses.push(item);
  }
  return { responses };
}

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const NOW_ISO = '2026-12-18T12:34:56.789Z';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-query-coalesce-')),
});

afterAll(async () => {
  await pg.stop();
});

async function seedUser(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
    VALUES (${ACTOR_ID}, ${NOW_ISO}, ${NOW_ISO}, ${true}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_devices (id, created_at, updated_at, user_id, platform, device_model_name, last_seen_at, deleted_at)
    VALUES (${DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
    VALUES (${'ea-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'google'}, ${'ext-1'}, ${JSON.stringify({ verified: true })}, ${null})
  `);
  await db.run(sql`
    INSERT INTO profile (id, created_at, updated_at, username, username_norm, deleted_at)
    VALUES (${ACTOR_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'CoalescePlayer'}, ${'coalesceplayer'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO chess_puzzle_profiles (id, created_at, updated_at, owner_id, rating, rating_deviation, volatility_micros, last_interaction_at, deleted_at)
    VALUES (${'pp-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${1525}, ${120}, ${60000}, ${NOW_ISO}, ${null})
  `);
}

type QueryMetrics = {
  readonly statements: string[];
  waves: number;
};

function countingSqlClient(inner: SqlClient, metrics: QueryMetrics): SqlClient {
  let inFlight = 0;
  return propagateRequestMeta(inner, {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (q) => {
      if (inFlight === 0) metrics.waves += 1;
      inFlight += 1;
      metrics.statements.push(q.sql);
      return inner.query(q).finally(() => {
        inFlight -= 1;
      });
    },
    run: (q) => inner.run(q),
    prepare: (q) => inner.prepare(q),
    transaction: (fn, mode) => inner.transaction(fn, mode),
  });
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
    app: APP,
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
  }[]
) {
  const res = await server.request('https://api.example.test/api/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': DEVICE_ID,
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
    await seedUser(setup.sqlClient);
  } finally {
    await setup.sqlClient.disconnect();
  }
}

function stripCheckpoint(
  entry: Record<string, unknown>
): Record<string, unknown> {
  const { checkpoint: _ignored, ...rest } = entry;
  return rest;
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
  { name: 'puzzleContentPlatformPacks', params: { afterId: '' } },
  { name: 'puzzleContentPublished', params: { afterId: '' } },
  { name: 'puzzleContentOwned', params: { afterId: '' } },
  { name: 'puzzleContentAttemptsOwned', params: { afterId: '' } },
  { name: 'puzzleContentPackProgress', params: { afterId: '' } },
] as const;

test('startup POST /api/query coalesces Postgres reads into two database waves with identical responses and hashes', async () => {
  await migrateAndSeed();

  const metrics: QueryMetrics = { statements: [], waves: 0 };
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }]);

  metrics.statements.length = 0;
  metrics.waves = 0;
  const batched = await postQuery(server, STARTUP_QUERIES);
  const batchedStatements = [...metrics.statements];
  const startupWaves = metrics.waves;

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
  expect(startupWaves).toBeLessThanOrEqual(2);
  expect(batchedStatements.length).toBeLessThanOrEqual(7);
  expect(
    batchedStatements.some((stmt) =>
      stmt.startsWith('WITH _b0 AS MATERIALIZED')
    )
  ).toBe(true);

  metrics.statements.length = 0;
  metrics.waves = 0;
  const extended = await postQuery(server, EXTENDED_QUERIES);
  expect(extended.responses).toHaveLength(EXTENDED_QUERIES.length);
  expect(metrics.waves).toBeLessThanOrEqual(2);
  expect(metrics.statements.length).toBeLessThanOrEqual(7);
});
