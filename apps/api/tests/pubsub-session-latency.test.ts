import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mountProductApp } from '@apps/api/product-server-mount';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import {
  decodeHubGrants,
  HUB_GRANTS_HEADER,
} from '@platform/pubsub-websocket-server/hub-http';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  bumpRequestReadVersion,
  propagateRequestMeta,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import {
  SYNC_PROTOCOL_PARAM,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import type { PubSubTopicCtx } from '@product/app-module-shared/server';
import type { OpenSqlClient } from '@product/app-module-shared/sync';
import { createServer } from '@product/app-root-server/create-server';
import { openRequestDb } from '@product/app-root-server/open-request-db-postgres';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { APP_AUTH_PROVIDER } from '@product/app-shell-server/app-auth-provider';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import { migrateHarnessPostgres } from '@product/app-shell-server/migrate-harness-postgres';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { noRooms } from './mounted-api.fixture';

const ANON_USER_ID = '11111111-1111-4111-8111-111111111111';
const SIGNED_IN_ID = '33333333-3333-4333-8333-333333333333';
const IDP_USER_ID = '55555555-5555-4555-8555-555555555555';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const AUTH_SECRET = 'a'.repeat(48);
const SESSION_TOKEN = 'pubsub-session-latency-token-1234567890';
const NOW_ISO = '2026-12-20T12:34:56.789Z';
const EXPIRES_ISO = '2026-12-27T12:34:56.789Z';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-pubsub-session-')),
});

afterAll(async () => {
  await pg.stop();
});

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
    const db = setup.sqlClient;
    await db.run(sql`
      INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
      VALUES (${ANON_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${true}, ${null}),
             (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null})
    `);
    await db.run(sql`
      INSERT INTO auth_devices (id, created_at, updated_at, user_id, platform, device_model_name, last_seen_at, deleted_at)
      VALUES (${DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${ANON_USER_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null})
    `);
    await db.run(sql`
      INSERT INTO idp_users (id, created_at, updated_at, email, name, deleted_at)
      VALUES (${IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'signedin@example.test'}, ${'SignedIn'}, ${null})
    `);
    const tokenHash = createHash('sha256')
      .update(`${AUTH_SECRET}\0${SESSION_TOKEN}`)
      .digest('hex');
    await db.run(sql`
      INSERT INTO idp_sessions (id, created_at, updated_at, user_id, token_hash, expires_at, deleted_at)
      VALUES (${'sess-pubsub-1'}, ${NOW_ISO}, ${NOW_ISO}, ${IDP_USER_ID}, ${tokenHash}, ${EXPIRES_ISO}, ${null})
    `);
    await db.run(sql`
      INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
      VALUES (${'ea-pubsub-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'idp'}, ${IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null})
    `);
  } finally {
    await setup.sqlClient.disconnect();
  }
}

type RequestMetrics = {
  readonly statements: string[];
  readonly openCalls: Parameters<OpenSqlClient>[0][];
  waves: number;
};

function countingSqlClient(
  inner: SqlClient,
  metrics: RequestMetrics
): SqlClient {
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

async function bootServer(
  metrics: RequestMetrics,
  adminAccountIds: readonly string[] = [],
  startMs = Date.parse(NOW_ISO)
) {
  const { clock, timers } = createHarnessClock({ startMs });
  let ids = 0;
  const dbScope = appPostgresDbScope();
  const env: ServerEnv = {
    clock,
    timers,
    createId: () => `id-${String(++ids)}`,
    random: () => 0.5,
    seed: 1n,
    openSqlClient: async (opts) => {
      metrics.openCalls.push(opts);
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
    adminAccountIds,
    serverUrl: 'https://api.example.test',
    skipDatabaseUrlPolicy: true,
    fetch: () => Promise.reject(new Error('no network in this test')),
  };
  const mounted = await mountProductApp({
    serverEnv: env,
    billing: null,
    rooms: noRooms,
  });
  return createServer(env, {
    app: mounted.app,
    servers: mounted.servers,
  });
}

function captureHub(captured: { grants: readonly string[] | null }) {
  return {
    PUBSUB_HUB: {
      idFromName: (name: string) => ({ name }),
      get: () => ({
        fetch: async (request: Request) => {
          const raw = request.headers.get(HUB_GRANTS_HEADER);
          captured.grants =
            raw === null ? null : (decodeHubGrants(raw) ?? null);
          return new Response(null, { status: 200 });
        },
      }),
    },
  };
}

function resetMetrics(metrics: RequestMetrics): void {
  metrics.statements.length = 0;
  metrics.openCalls.length = 0;
  metrics.waves = 0;
}

async function openPubsub(
  server: Awaited<ReturnType<typeof bootServer>>,
  query: string
) {
  const captured: { grants: readonly string[] | null } = { grants: null };
  const res = await server.request(
    `https://api.example.test/api/pubsub?${query}`,
    { headers: { upgrade: 'websocket' } },
    captureHub(captured)
  );
  expect(res.status).toBe(200);
  return captured.grants;
}

await migrateAndSeed();

async function withLiveRooms(run: (db: SqlClient) => Promise<void>) {
  const { sqlClient: db } = await openRequestDb(pg.url, appPostgresDbScope(), {
    now: () => Date.parse(NOW_ISO),
    connections: 1,
  });
  try {
    await db.run(sql`
      INSERT INTO spaces (id, host_member_id, created_at, updated_at, visibility)
      VALUES ('member-room', ${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, 'private'),
             ('guest-room', ${ANON_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, 'private')
    `);
    await run(db);
  } finally {
    await db.run(
      sql`DELETE FROM spaces WHERE spaces.id IN ('member-room', 'guest-room')`
    );
    await db.disconnect();
  }
}

test('a cold event link after six minutes reads the session and only its live rooms together', async () => {
  await withLiveRooms(async (db) => {
    const metrics: RequestMetrics = { statements: [], openCalls: [], waves: 0 };
    const server = await bootServer(metrics, [], Date.parse(NOW_ISO) + 360_000);
    const guest = `anonId=${DEVICE_ID}`;
    const member = `${guest}&token=${SESSION_TOKEN}`;
    const rooms = async (query: string) =>
      (await openPubsub(server, query))?.filter((topic) =>
        topic.startsWith('room:')
      );
    expect(await rooms(member)).toEqual(['room:member-room']);
    const sessionReads = metrics.statements.filter(
      (s) => !s.includes('client_config')
    );
    expect(sessionReads).toHaveLength(1);
    expect(sessionReads[0]).toContain('idp_sessions');
    expect(sessionReads[0]).toContain('spaces_users');
    resetMetrics(metrics);
    expect(await rooms(guest)).toEqual(['room:guest-room']);
    expect(metrics.statements).toHaveLength(1);
    expect(metrics.statements[0]).toContain('auth_devices');
    expect(metrics.statements[0]).toContain('spaces_users');
    await db.run(
      sql`UPDATE spaces SET stopped_at = ${NOW_ISO} WHERE id = 'member-room'`
    );
    resetMetrics(metrics);
    expect(await rooms(member)).toEqual([]);
    expect(metrics.statements).toHaveLength(1);
  });
}, 30_000);

test('the live link uses guest rooms when an expired member session falls back to its guest', async () => {
  await withLiveRooms(async () => {
    const metrics: RequestMetrics = { statements: [], openCalls: [], waves: 0 };
    const server = await bootServer(metrics, [], Date.parse(EXPIRES_ISO) + 1);
    const grants = await openPubsub(
      server,
      `anonId=${DEVICE_ID}&token=${SESSION_TOKEN}`
    );
    expect(grants?.filter((topic) => topic.startsWith('room:'))).toEqual([
      'room:guest-room',
    ]);
    expect(grants).toContain(`user:${ANON_USER_ID}`);
  });
}, 30_000);

test('only a matching player and current room versions can reuse the startup read once', async () => {
  await withLiveRooms(async (inner) => {
    const servers = composeSubServers(
      appSubServers({ billing: null, rooms: noRooms })
    );
    const metrics: RequestMetrics = { statements: [], openCalls: [], waves: 0 };
    const db = withScopedRequestCache(countingSqlClient(inner, metrics));
    const link = { db, deviceId: DEVICE_ID, nowMs: Date.parse(NOW_ISO) };
    const guest = { ...link, actorId: ANON_USER_ID, accountId: null };
    const prepare = () => {
      resetMetrics(metrics);
      servers.prefetchPubsubTopics?.({ ...link, hasBearer: false });
    };
    const rooms = async (ctx: PubSubTopicCtx) =>
      (await servers.pubsubTopics(ctx)).filter((topic) =>
        topic.startsWith('room:')
      );
    prepare();
    expect(await rooms(guest)).toEqual(['room:guest-room']);
    expect(metrics.statements).toHaveLength(1);
    expect(await rooms(guest)).toEqual(['room:guest-room']);
    expect(metrics.statements).toHaveLength(2);
    for (const key of ['spaces', 'spaces_users']) {
      prepare();
      bumpRequestReadVersion(db, key);
      expect(await rooms(guest)).toEqual(['room:guest-room']);
      expect(metrics.statements).toHaveLength(2);
    }
    for (const change of [{ deviceId: 'other' }, { accountId: ANON_USER_ID }]) {
      prepare();
      expect(await rooms({ ...guest, ...change })).toEqual(['room:guest-room']);
      expect(metrics.statements).toHaveLength(2);
    }
    prepare();
    expect(await rooms({ ...guest, actorId: SIGNED_IN_ID })).toEqual([
      'room:member-room',
    ]);
    expect(metrics.statements).toHaveLength(2);
    const query = db.query;
    db.query = () => Promise.reject(new Error('initial room read failed'));
    prepare();
    db.query = query;
    expect(await rooms(guest)).toEqual(['room:guest-room']);
    expect(metrics.statements).toHaveLength(1);
  });
}, 30_000);

test('cold and warm /api/pubsub handshakes avoid billing_subscriptions and overlap warm config reads', async () => {
  const warmupServer = await bootServer({
    statements: [],
    openCalls: [],
    waves: 0,
  });
  await openPubsub(warmupServer, `anonId=${DEVICE_ID}`);

  const metrics: RequestMetrics = { statements: [], openCalls: [], waves: 0 };
  const server = await bootServer(metrics);

  expect(await openPubsub(server, `anonId=${DEVICE_ID}`)).toEqual([
    `user:${ANON_USER_ID}`,
    'system:client_config',
    'system:chess_puzzles',
    'system:game-puzzle-content',
    'system:game-puzzle-platform-content',
    'system:game-puzzle-authors-left',
  ]);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('billing_subscriptions'))
  ).toHaveLength(0);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('client_config'))
  ).toHaveLength(1);
  expect(metrics.openCalls).toEqual([{ connections: 1 }]);

  resetMetrics(metrics);
  await openPubsub(server, `anonId=${DEVICE_ID}`);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('billing_subscriptions'))
  ).toHaveLength(0);
  expect(metrics.openCalls).toEqual([{ connections: 1 }]);
  expect(metrics.waves).toBe(1);
  expect(metrics.statements).toHaveLength(1);

  resetMetrics(metrics);
  expect(
    await openPubsub(server, `anonId=${DEVICE_ID}&token=${SESSION_TOKEN}`)
  ).toEqual([
    `user:${SIGNED_IN_ID}`,
    'system:client_config',
    'system:chess_puzzles',
    'system:game-puzzle-content',
    'system:game-puzzle-platform-content',
    'system:game-puzzle-authors-left',
  ]);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('billing_subscriptions'))
  ).toHaveLength(0);
  expect(metrics.openCalls).toEqual([{ connections: 1 }]);
  expect(metrics.waves).toBe(1);
  expect(metrics.statements).toHaveLength(1);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('client_config'))
  ).toHaveLength(0);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('idp_sessions'))
  ).toHaveLength(1);
}, 30_000);

test('an app too old for the product gets no live link, and nothing is read for it', async () => {
  const metrics: RequestMetrics = { statements: [], openCalls: [], waves: 0 };
  const server = await bootServer(metrics);
  const captured: { grants: readonly string[] | null } = { grants: null };
  const link = (version: string) =>
    server.request(
      `https://api.example.test/api/pubsub?anonId=${DEVICE_ID}&${SYNC_PROTOCOL_PARAM}=${version}`,
      { headers: { upgrade: 'websocket' } },
      captureHub(captured)
    );

  expect((await link(String(SYNC_PROTOCOL_VERSION))).status).toBe(200);
  expect(captured.grants).toContain(`user:${ANON_USER_ID}`);
  captured.grants = null;
  resetMetrics(metrics);

  for (const version of [String(SYNC_PROTOCOL_VERSION - 1), '', 'four']) {
    const refused = await link(version);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'upgrade_required' });
  }
  expect(captured.grants).toBeNull();
  expect(metrics.statements).toEqual([]);
}, 30_000);

test('POST /api/identity/refresh coalesces concurrent outer, transaction, and push-row queries', async () => {
  const metrics: RequestMetrics = { statements: [], openCalls: [], waves: 0 };
  const server = await bootServer(metrics);

  const res = await server.request(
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
  expect(res.status).toBe(200);
  const coalesced = metrics.statements.filter((stmt) =>
    stmt.startsWith('WITH _b0 AS MATERIALIZED')
  );
  expect(
    coalesced.some(
      (stmt) =>
        stmt.includes('FROM auth_external_accounts') &&
        stmt.includes('FROM auth_devices')
    )
  ).toBe(true);
  expect(
    coalesced.some(
      (stmt) =>
        stmt.includes('FROM auth_users') &&
        stmt.includes('FROM auth_devices') &&
        stmt.includes('FROM auth_account_devices') &&
        stmt.includes('FROM auth_external_accounts')
    )
  ).toBe(true);
  expect(metrics.statements.length).toBeLessThanOrEqual(8);
}, 30_000);

test('cold signed-in admin /api/pubsub grants what everybody gets without querying billing_subscriptions', async () => {
  const metrics: RequestMetrics = { statements: [], openCalls: [], waves: 0 };
  const server = await bootServer(metrics, [SIGNED_IN_ID]);
  const captured: { grants: readonly string[] | null } = { grants: null };

  const res = await server.request(
    `https://api.example.test/api/pubsub?anonId=${DEVICE_ID}&token=${SESSION_TOKEN}`,
    {
      headers: { upgrade: 'websocket' },
    },
    captureHub(captured)
  );
  expect(res.status).toBe(200);
  expect(captured.grants).toEqual([
    `user:${SIGNED_IN_ID}`,
    'system:client_config',
    'system:chess_puzzles',
    'system:game-puzzle-content',
    'system:game-puzzle-platform-content',
    'system:game-puzzle-authors-left',
  ]);
  expect(
    metrics.statements.filter((stmt) => stmt.includes('billing_subscriptions'))
  ).toHaveLength(0);
  expect(metrics.openCalls).toEqual([{ connections: 1 }]);
}, 30_000);
