import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { createServer } from '@product/app-root-server/create-server';
import { openRequestDb } from '@product/app-root-server/open-request-db-postgres';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { APP_AUTH_PROVIDER } from '@product/app-shell-server/app-auth-provider';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import { productServerApp } from '@product/app-shell-server/app-sub-servers-core';
import { migrateHarnessPostgres } from '@product/app-shell-server/migrate-harness-postgres';
import { APP } from '@product/app-shell-shared/app-subs';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { noRooms } from './mounted-api.fixture';

const SIGNED_IN_ID = '33333333-3333-4333-8333-333333333333';
const IDP_USER_ID = '55555555-5555-4555-8555-555555555555';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const AUTH_SECRET = 'a'.repeat(48);
const SESSION_TOKEN = 'cold-query-latency-token-1234567890';
const NOW_ISO = '2026-12-18T12:34:56.789Z';
const EXPIRES_ISO = '2026-12-25T12:34:56.789Z';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-cold-query-')),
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
  await setup.sqlClient.run(sql`
    INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
    VALUES (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null})
  `);
  await setup.sqlClient.run(sql`
    INSERT INTO idp_users (id, created_at, updated_at, email, name, deleted_at)
    VALUES (${IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'cold@example.test'}, ${'Cold'}, ${null})
  `);
  const tokenHash = createHash('sha256')
    .update(`${AUTH_SECRET}\0${SESSION_TOKEN}`)
    .digest('hex');
  await setup.sqlClient.run(sql`
    INSERT INTO idp_sessions (id, created_at, updated_at, user_id, token_hash, expires_at, deleted_at)
    VALUES (${'sess-cold-1'}, ${NOW_ISO}, ${NOW_ISO}, ${IDP_USER_ID}, ${tokenHash}, ${EXPIRES_ISO}, ${null})
  `);
  await setup.sqlClient.run(sql`
    INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
    VALUES (${'ea-cold-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'idp'}, ${IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null})
  `);
  await setup.sqlClient.run(sql`
    INSERT INTO profile (id, created_at, updated_at, username, username_norm, deleted_at)
    VALUES (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'ColdPlayer'}, ${'coldplayer'}, ${null})
  `);
} finally {
  await setup.sqlClient.disconnect();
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
      AUTH_SECRET,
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

test('cold-isolate POST /api/query with ExecutionContext defers client_config materialization into waitUntil and keeps <=2 waves', async () => {
  const warmup = await bootServer({ statements: [], waves: 0 });
  const warmRes = await warmup.request('https://api.example.test/api/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': DEVICE_ID,
      authorization: `Bearer ${SESSION_TOKEN}`,
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries: [{ name: 'ownUser', params: {} }] }),
  });
  expect(warmRes.status).toBe(200);

  const coldMetrics: QueryMetrics = { statements: [], waves: 0 };
  const coldServer = await bootServer(coldMetrics);
  const background: Promise<unknown>[] = [];
  const executionCtx = {
    waitUntil(work: Promise<unknown>) {
      background.push(work);
    },
    passThroughOnException() {
      return undefined;
    },
    props: {},
  };
  const queries = [
    ...APP.sessionQueries.map((name) => ({ name, params: {} })),
    { name: 'matchRecord', params: { userId: SIGNED_IN_ID } },
    { name: 'matchActivity', params: { userId: SIGNED_IN_ID } },
    { name: 'matchLeaderboard', params: { userId: SIGNED_IN_ID } },
    { name: 'billingSummary', params: {} },
    { name: 'userProfileView', params: { userId: SIGNED_IN_ID } },
    { name: 'userActivityFeed', params: { userId: SIGNED_IN_ID } },
    { name: 'recommendedFriends', params: {} },
  ];
  const res = await coldServer.fetch(
    new Request('https://api.example.test/api/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': DEVICE_ID,
        authorization: `Bearer ${SESSION_TOKEN}`,
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries }),
    }),
    {},
    executionCtx
  );
  expect(res.status).toBe(200);
  expect(coldMetrics.waves).toBeLessThanOrEqual(2);
  expect(background.length).toBeGreaterThan(0);
  await Promise.all(background);
});

test('a warm signed-in read looks up the subscription by account id, and only for a query that needs it', async () => {
  const metrics: QueryMetrics = { statements: [], waves: 0 };
  const server = await bootServer(metrics);
  const background: Promise<unknown>[] = [];
  const executionCtx = {
    waitUntil(work: Promise<unknown>) {
      background.push(work);
    },
    passThroughOnException() {
      return undefined;
    },
    props: {},
  };
  const makeRequest = (name = 'mySubscription') =>
    new Request('https://api.example.test/api/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': DEVICE_ID,
        authorization: `Bearer ${SESSION_TOKEN}`,
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name, params: {} }] }),
    });

  expect((await server.fetch(makeRequest(), {}, executionCtx)).status).toBe(
    200
  );
  await Promise.all(background.splice(0));

  metrics.statements.length = 0;
  metrics.waves = 0;
  const followUp = await server.fetch(makeRequest(), {}, executionCtx);
  expect(followUp.status).toBe(200);
  expect(metrics.waves).toBeLessThanOrEqual(2);
  const subQueries = metrics.statements.filter((stmt) =>
    stmt.includes('billing_subscriptions')
  );
  expect(subQueries.length).toBeGreaterThan(0);
  expect(
    subQueries.some(
      (stmt) =>
        stmt.includes('FROM billing_subscriptions') &&
        stmt.includes('WHERE account_id =')
    )
  ).toBe(true);
  expect(
    subQueries.some((stmt) =>
      stmt.includes('FROM billing_subscriptions b\n    WHERE b.account_id = (')
    )
  ).toBe(false);
  await Promise.all(background.splice(0));

  metrics.statements.length = 0;
  const plain = await server.fetch(makeRequest('ownUser'), {}, executionCtx);
  expect(plain.status).toBe(200);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('billing_subscriptions'))
  ).toEqual([]);
  await Promise.all(background);
});
