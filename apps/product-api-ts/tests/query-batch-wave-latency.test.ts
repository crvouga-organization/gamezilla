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
import { productServerApp } from '@libs/runtime-server-ts/app-sub-servers-core';
import { migrateHarnessPostgres } from '@libs/runtime-server-ts/migrate-harness-postgres';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { composeSubServers } from '@libs/sub-shared-ts/compose-server';
import { createSubscriptionProviders } from '@pkgs/billing-root-shared-ts/providers';
import type { SubscriptionBilling } from '@pkgs/billing-root-shared-ts/subscription';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { createRecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import { noRooms } from './mounted-api.fixture';
import {
  ACTOR_ID,
  countingSqlClient,
  createMetrics,
  DEVICE_ID,
  NOW_ISO,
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
  dataDir: mkdtempSync(join(tmpdir(), 'pg-query-wave-latency-')),
});

afterAll(async () => {
  await pg.stop();
});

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

function unusedBillingMethod(): never {
  throw new Error('unexpected billing provider call in query latency test');
}

function stubBillingProviders(): NonNullable<ServerEnv['billing']> {
  const provider: SubscriptionBilling = {
    provider: 'stripe',
    cancelSubscription: unusedBillingMethod,
    readPayments: unusedBillingMethod,
    refundPayment: unusedBillingMethod,
    startCheckout: unusedBillingMethod,
    closeCheckouts: unusedBillingMethod,
    readLiveSubscription: async () => null,
    openPortal: unusedBillingMethod,
    readCallback: unusedBillingMethod,
    readSubscription: unusedBillingMethod,
    listSubscriptions: unusedBillingMethod,
    readPaidCheckout: unusedBillingMethod,
  };
  return createSubscriptionProviders({ all: [provider], checkout: 'stripe' });
}

async function bootServer(metrics: QueryMetrics) {
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse(NOW_ISO),
  });
  let ids = 0;
  const dbScope = appPostgresDbScope();
  const billing = stubBillingProviders();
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
    billing,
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
    servers: composeSubServers(appSubServers({ billing, rooms: noRooms })),
  });
}

async function postQuery(
  server: Awaited<ReturnType<typeof bootServer>>,
  queries: readonly {
    readonly name: string;
    readonly params: Record<string, unknown>;
  }[],
  bearerToken?: string
) {
  const res = await server.request('https://api.example.test/api/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': DEVICE_ID,
      ...(bearerToken === undefined
        ? {}
        : { authorization: `Bearer ${bearerToken}` }),
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries }),
  });
  expect(res.status).toBe(200);
  return parseQueryResponseBody(await res.json());
}

const SIGNED_STARTUP = [
  ...APP.sessionQueries.map((name) => ({ name, params: {} })),
  { name: 'matchRecord', params: { userId: SIGNED_IN_ID } },
  { name: 'matchActivity', params: { userId: SIGNED_IN_ID } },
  { name: 'matchLeaderboard', params: { userId: SIGNED_IN_ID } },
  { name: 'billingSummary', params: {} },
] as const;

test('self social batches and full-sync(34..37) stay within 1 Postgres RTT', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], SESSION_TOKEN);
  await postQuery(server, [{ name: 'ownUser', params: {} }]);

  resetMetrics(metrics);
  const guestSelfSocial = await postQuery(server, [
    { name: 'userProfileView', params: { userId: ACTOR_ID } },
    { name: 'userActivityFeed', params: { userId: ACTOR_ID } },
    { name: 'profilesByIds', params: { ids: [ACTOR_ID] } },
  ]);
  expect(guestSelfSocial.responses.map((r) => r['status'])).toEqual([
    'ok',
    'ok',
    'ok',
  ]);
  expect(metrics.waves).toBe(1);
  expect(metrics.statements.length).toBeLessThanOrEqual(2);

  resetMetrics(metrics);
  await postQuery(
    server,
    [
      ...SIGNED_STARTUP,
      { name: 'spaceByLink', params: { spaceId: SPACE_ID } },
      { name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } },
    ],
    SESSION_TOKEN
  );
  expect(metrics.waves).toBe(1);
  expect(metrics.statements.length).toBeLessThanOrEqual(3);

  resetMetrics(metrics);
  await postQuery(
    server,
    [
      ...SIGNED_STARTUP,
      { name: 'userProfileView', params: { userId: SIGNED_IN_ID } },
      { name: 'userActivityFeed', params: { userId: SIGNED_IN_ID } },
      { name: 'spaceByLink', params: { spaceId: SPACE_ID } },
      { name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } },
      { name: 'recommendedFriends', params: { limit: 8 } },
    ],
    SESSION_TOKEN
  );
  expect(metrics.waves).toBe(1);
  expect(metrics.statements.length).toBeLessThanOrEqual(4);
});

test('billingSummary with mixed puzzleContent batches finishes in 1 Postgres RTT', async () => {
  const metrics = createMetrics();
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], SESSION_TOKEN);

  resetMetrics(metrics);
  const billingAndPuzzles = await postQuery(
    server,
    [
      { name: 'billingSummary', params: {} },
      { name: 'puzzleContentOwned', params: { gameId: 'chess', afterId: '' } },
      { name: 'puzzleContentAttemptsOwned', params: { gameId: 'chess' } },
      {
        name: 'puzzleContentAttemptsOwned',
        params: {
          gameId: 'chess',
          packRevisionId: 'rev-own-1',
          unfinishedOnly: true,
        },
      },
      { name: 'puzzleContentPackProgress', params: { gameId: 'chess' } },
    ],
    SESSION_TOKEN
  );
  expect(billingAndPuzzles.responses.slice(1).map((r) => r['status'])).toEqual([
    'ok',
    'ok',
    'ok',
    'ok',
  ]);
  expect(metrics.waves).toBe(1);
  expect(metrics.statements.length).toBeLessThanOrEqual(2);
});
