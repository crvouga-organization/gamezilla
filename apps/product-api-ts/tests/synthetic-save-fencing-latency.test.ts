import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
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

const POP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const POP_DEVICE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const POP_IDP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const EXPIRED_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EXPIRED_DEVICE_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const EXPIRED_IDP_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const MONITOR_ID = '12121212-1212-4121-8121-121212121212';
const MONITOR_DEVICE_ID = '34343434-3434-4343-8343-343434343434';
const MONITOR_IDP_ID = 'synthetic-monitor:health-probe-1';
const SPACE_ID = '99999999-9999-4999-8999-999999999999';
const AUTH_SECRET = 'a'.repeat(48);
const POP_TOKEN = 'synthetic-pop-save-tail-token-1234567890';
const EXPIRED_TOKEN = 'expired-pop-save-tail-token-1234567890';
const MONITOR_TOKEN = 'synthetic-monitor-save-tail-token-1234567890';
const NOW_ISO = '2026-12-20T12:00:00.000Z';
const EXPIRES_ISO = '2026-12-27T12:00:00.000Z';
const PAST_LEASE_ISO = '2026-12-20T11:59:00.000Z';

const DEVICE_ARGS = {
  platform: 'web',
  os_name: 'linux',
  os_version: '1',
  device_model_name: 'browser',
  device_brand: null,
  device_name: null,
  app_version: '1.0',
  app_build_number: '1',
  user_agent: 'ua',
};

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-synth-save-')),
});

afterAll(async () => {
  await pg.stop();
});

type StatementRecord = { readonly wave: number; readonly sql: string };
type SaveMetrics = { readonly statements: StatementRecord[]; waves: number };

function countingSqlClient(inner: SqlClient, metrics: SaveMetrics): SqlClient {
  let inFlight = 0;
  const track = <T>(querySql: string, exec: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) metrics.waves += 1;
    const wave = metrics.waves;
    inFlight += 1;
    metrics.statements.push({
      wave,
      sql: querySql.replace(/\s+/g, ' ').trim(),
    });
    return exec().finally(() => {
      inFlight -= 1;
    });
  };
  const wrapTx = (client: SqlClient): SqlClient =>
    propagateRequestMeta(client, {
      ...('dbScope' in client && client.dbScope !== undefined
        ? { dbScope: client.dbScope }
        : {}),
      connect: () => client.connect(),
      disconnect: () => client.disconnect(),
      prepare: (q) => client.prepare(q),
      query: (q) => track(q.sql, () => client.query(q)),
      run: (q) => track(q.sql, () => client.run(q)),
      transaction: (fn, mode) => client.transaction(fn, mode),
    });
  return propagateRequestMeta(inner, {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => track(q.sql, () => inner.query(q)),
    run: (q) => track(q.sql, () => inner.run(q)),
    transaction: (fn, mode) => inner.transaction((tx) => fn(wrapTx(tx)), mode),
  });
}

const noopRooms: Parameters<typeof appSubServers>[0]['rooms'] = {
  read: async () => ({}),
  hasAuthority: async () => false,
  setAvailability: async () => undefined,
  send: async () => ({ ok: true as const, state: {} }),
  disconnect: async () => undefined,
  sendAndDisconnect: async () => ({ ok: true as const, state: {} }),
  eraseIdentity: async () => undefined,
};

async function migrateAndSeed(): Promise<void> {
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
    const hash = (token: string) =>
      createHash('sha256').update(`${AUTH_SECRET}\0${token}`).digest('hex');
    await setup.sqlClient.run(sql`
      INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
      VALUES (${POP_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
             (${EXPIRED_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
             (${MONITOR_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO auth_devices (id, created_at, updated_at, user_id, platform, device_model_name, last_seen_at, deleted_at)
      VALUES (${POP_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${POP_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null}),
             (${EXPIRED_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${EXPIRED_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null}),
             (${MONITOR_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${MONITOR_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO idp_users (id, created_at, updated_at, email, name, deleted_at)
      VALUES (${POP_IDP_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'pop-active@example.test'}, ${'PopActive'}, ${null}),
             (${EXPIRED_IDP_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'pop-expired@example.test'}, ${'PopExpired'}, ${null}),
             (${MONITOR_IDP_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'monitor@example.test'}, ${'Monitor'}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO idp_sessions (id, created_at, updated_at, user_id, token_hash, expires_at, deleted_at)
      VALUES (${'sess-1'}, ${NOW_ISO}, ${NOW_ISO}, ${POP_IDP_ID}, ${hash(POP_TOKEN)}, ${EXPIRES_ISO}, ${null}),
             (${'sess-2'}, ${NOW_ISO}, ${NOW_ISO}, ${EXPIRED_IDP_ID}, ${hash(EXPIRED_TOKEN)}, ${EXPIRES_ISO}, ${null}),
             (${'sess-3'}, ${NOW_ISO}, ${NOW_ISO}, ${MONITOR_IDP_ID}, ${hash(MONITOR_TOKEN)}, ${EXPIRES_ISO}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
      VALUES (${'ea-1'}, ${NOW_ISO}, ${NOW_ISO}, ${POP_ID}, ${'idp'}, ${POP_IDP_ID}, ${JSON.stringify({ verified: true })}, ${null}),
             (${'ea-2'}, ${NOW_ISO}, ${NOW_ISO}, ${EXPIRED_ID}, ${'idp'}, ${EXPIRED_IDP_ID}, ${JSON.stringify({ verified: true })}, ${null}),
             (${'ea-3'}, ${NOW_ISO}, ${NOW_ISO}, ${MONITOR_ID}, ${'idp'}, ${MONITOR_IDP_ID}, ${JSON.stringify({ verified: true })}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO population_users (
        id, created_at, updated_at, deleted_at, account_id, email, worker_id, device_id, generation, lease_until, paused
      )
      VALUES (
        ${'pop-row-1'}, ${NOW_ISO}, ${NOW_ISO}, ${null}, ${POP_ID},
        ${'pop-active@example.test'}, ${'worker-1'}, ${POP_DEVICE_ID}, ${1}, ${EXPIRES_ISO}, ${false}
      ), (
        ${'pop-row-2'}, ${NOW_ISO}, ${NOW_ISO}, ${null}, ${EXPIRED_ID},
        ${'pop-expired@example.test'}, ${'worker-1'}, ${EXPIRED_DEVICE_ID}, ${1}, ${PAST_LEASE_ISO}, ${false}
      )
    `);
  } finally {
    await setup.sqlClient.disconnect();
  }
}

const counters = { id: 0, mut: 0 };

async function bootServer(metrics: SaveMetrics) {
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse(NOW_ISO),
  });
  const dbScope = appPostgresDbScope();
  const env: ServerEnv = {
    clock,
    timers,
    createId: () => `id-${String(++counters.id)}`,
    random: () => 0.5,
    seed: 1n,
    openSqlClient: async (opts) => {
      const opened = await openRequestDb(pg.url, dbScope, {
        now: clock.now,
        ...(opts?.connections === undefined
          ? {}
          : { connections: opts.connections }),
        ...(opts?.expectedReads === undefined
          ? {}
          : { expectedReads: opts.expectedReads }),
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
    app: APP,
    servers: composeSubServers(
      appSubServers({ billing: null, rooms: noopRooms })
    ),
    rooms: noopRooms,
  });
}

function postMutationsRaw(
  server: Awaited<ReturnType<typeof bootServer>>,
  args: {
    readonly deviceId: string;
    readonly bearerToken: string;
    readonly mutations: readonly {
      readonly name: string;
      readonly args: Record<string, unknown>;
    }[];
  }
) {
  return server.request('https://api.example.test/api/mutations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': args.deviceId,
      authorization: `Bearer ${args.bearerToken}`,
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: args.mutations.map((m) => {
        counters.mut += 1;
        return {
          id: `mut-synth-${String(counters.mut)}`,
          name: m.name,
          args: JSON.stringify(m.args),
          clientId: 'client-1',
          seq: counters.mut,
          createdAt: NOW_ISO,
          originTraceparent: null,
        };
      }),
    }),
  });
}

function resetMetrics(metrics: SaveMetrics): void {
  metrics.statements.length = 0;
  metrics.waves = 0;
}

function populationFenceStats(metrics: SaveMetrics) {
  return {
    updates: metrics.statements.filter((s) =>
      s.sql.includes('UPDATE population_users')
    ),
    selects: metrics.statements.filter(
      (s) =>
        s.sql.includes('FROM population_users') &&
        !s.sql.includes('LEFT JOIN population_users')
    ),
    claim: metrics.statements.find((s) =>
      s.sql.includes('sync_engine_mutations_applied')
    ),
  };
}

await migrateAndSeed();

const sharedMetrics: SaveMetrics = { statements: [], waves: 0 };
const warmServer = await bootServer(sharedMetrics);
await postMutationsRaw(warmServer, {
  deviceId: MONITOR_DEVICE_ID,
  bearerToken: MONITOR_TOKEN,
  mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
});

test('synthetic population saves lock population_users once in wave 1 across single and batched mutations', async () => {
  resetMetrics(sharedMetrics);
  const single = await postMutationsRaw(warmServer, {
    deviceId: POP_DEVICE_ID,
    bearerToken: POP_TOKEN,
    mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
  });
  expect(single.status).toBe(200);
  const singleStats = populationFenceStats(sharedMetrics);
  expect(singleStats.updates).toHaveLength(1);
  expect(singleStats.updates[0]?.wave).toBe(singleStats.claim?.wave);
  expect(singleStats.selects).toEqual([]);

  resetMetrics(sharedMetrics);
  const batch = await postMutationsRaw(warmServer, {
    deviceId: POP_DEVICE_ID,
    bearerToken: POP_TOKEN,
    mutations: [
      { name: 'ensureProfile', args: {} },
      { name: 'ensureDevice', args: DEVICE_ARGS },
    ],
  });
  expect(batch.status).toBe(200);
  const batchStats = populationFenceStats(sharedMetrics);
  expect(batchStats.updates).toHaveLength(1);
  expect(batchStats.updates[0]?.wave).toBe(batchStats.claim?.wave);
  expect(batchStats.selects).toEqual([]);
});

test('synthetic monitor saves lock population_users once in wave 1, expired population leases still fail 401, and POST /api/query skips the lock', async () => {
  resetMetrics(sharedMetrics);
  const monitorBatch = await postMutationsRaw(warmServer, {
    deviceId: MONITOR_DEVICE_ID,
    bearerToken: MONITOR_TOKEN,
    mutations: [
      { name: 'ensureProfile', args: {} },
      { name: 'ensureDevice', args: DEVICE_ARGS },
    ],
  });
  expect(monitorBatch.status).toBe(200);
  const monitorStats = populationFenceStats(sharedMetrics);
  expect(monitorStats.updates).toHaveLength(1);
  expect(monitorStats.selects).toEqual([]);

  const expiredRes = await postMutationsRaw(warmServer, {
    deviceId: EXPIRED_DEVICE_ID,
    bearerToken: EXPIRED_TOKEN,
    mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
  });
  expect(expiredRes.status).toBe(401);

  resetMetrics(sharedMetrics);
  const queryRes = await warmServer.request(
    'https://api.example.test/api/query',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': POP_DEVICE_ID,
        authorization: `Bearer ${POP_TOKEN}`,
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name: 'ownDevices', params: {} }] }),
    }
  );
  expect(queryRes.status).toBe(200);
  expect(populationFenceStats(sharedMetrics).updates).toEqual([]);
});

// regression: storage-answers-quickly-wave1-split-and-extra-tx
test('cold unhinted synthetic startSpace coalesces auth, privacy, subscriptions, config, and readAhead into one Wave-1 read before SAVEPOINT and UPDATE population_users', async () => {
  const coldMetrics: SaveMetrics = { statements: [], waves: 0 };
  const coldServer = await bootServer(coldMetrics);
  const started = await postMutationsRaw(coldServer, {
    deviceId: POP_DEVICE_ID,
    bearerToken: POP_TOKEN,
    mutations: [
      {
        name: 'startSpace',
        args: { spaceId: '88888888-8888-4888-8888-888888888888' },
      },
    ],
  });
  expect(started.status).toBe(200);
  const wave1 = coldMetrics.statements.filter((s) => s.wave === 1);
  const coalesced = wave1.filter((s) =>
    s.sql.startsWith('WITH _b0 AS MATERIALIZED')
  );
  expect(coalesced).toHaveLength(1);
  const combined = coalesced[0]?.sql ?? '';
  expect(combined).toContain('FROM client_config');
  expect(combined).toContain('FROM billing_subscriptions');
  expect(combined).toContain('FROM idp_sessions');
  expect(combined).toContain('FROM profile_account_privacy');
  expect(combined).toContain('FROM spaces');
  const savepointIndex = wave1.findIndex((s) =>
    s.sql.includes('SAVEPOINT sync_engine_mutation')
  );
  const lockIndex = wave1.findIndex((s) =>
    s.sql.includes('UPDATE population_users')
  );
  const claimIndex = wave1.findIndex((s) =>
    s.sql.includes('INSERT INTO sync_engine_mutations_applied')
  );
  expect(savepointIndex).toBe(1);
  expect(lockIndex).toBeGreaterThan(savepointIndex);
  expect(claimIndex).toBeGreaterThan(savepointIndex);
  expect(wave1).toHaveLength(4);
});

test('markSpaceJoinAnnounced seals at write and confirms in 2 waves without post-write topic queries', async () => {
  const started = await postMutationsRaw(warmServer, {
    deviceId: MONITOR_DEVICE_ID,
    bearerToken: MONITOR_TOKEN,
    mutations: [{ name: 'startSpace', args: { spaceId: SPACE_ID } }],
  });
  expect(started.status).toBe(200);
  resetMetrics(sharedMetrics);
  const announced = await postMutationsRaw(warmServer, {
    deviceId: MONITOR_DEVICE_ID,
    bearerToken: MONITOR_TOKEN,
    mutations: [
      { name: 'markSpaceJoinAnnounced', args: { spaceId: SPACE_ID } },
    ],
  });
  expect(announced.status).toBe(200);
  expect(sharedMetrics.waves).toBeLessThanOrEqual(2);
});
