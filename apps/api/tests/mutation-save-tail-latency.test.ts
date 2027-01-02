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
import { migrateHarnessPostgres } from '@product/app-shell-server/migrate-harness-postgres';
import { APP } from '@product/app-shell-shared/app-subs';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';

const GUEST_ID = '11111111-1111-4111-8111-111111111111';
const GUEST_DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const SIGNED_IN_ID = '33333333-3333-4333-8333-333333333333';
const SIGNED_IN_DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const DELETED_ID = '55555555-5555-4555-8555-555555555555';
const DELETED_DEVICE_ID = '66666666-6666-4666-8666-666666666666';
const IDP_USER_ID = '77777777-7777-4777-8777-777777777777';
const DELETED_IDP_USER_ID = '88888888-8888-4888-8888-888888888888';
const SPACE_ID = '99999999-9999-4999-8999-999999999999';
const AUTH_SECRET = 'a'.repeat(48);
const SESSION_TOKEN = 'signed-in-save-tail-token-1234567890';
const DELETED_SESSION_TOKEN = 'deleted-save-tail-token-1234567890';
const NOW_ISO = '2026-12-20T12:00:00.000Z';
const EXPIRES_ISO = '2026-12-27T12:00:00.000Z';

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
  dataDir: mkdtempSync(join(tmpdir(), 'pg-save-tail-')),
});

afterAll(async () => {
  await pg.stop();
});

type StatementRecord = {
  readonly wave: number;
  readonly sql: string;
};

type SaveMetrics = {
  readonly statements: StatementRecord[];
  waves: number;
};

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
    await setup.sqlClient.run(sql`
      INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
      VALUES (${GUEST_ID}, ${NOW_ISO}, ${NOW_ISO}, ${true}, ${null}),
             (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
             (${DELETED_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO auth_devices (id, created_at, updated_at, user_id, platform, device_model_name, last_seen_at, deleted_at)
      VALUES (${GUEST_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${GUEST_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null}),
             (${SIGNED_IN_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null}),
             (${DELETED_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${DELETED_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO idp_users (id, created_at, updated_at, email, name, deleted_at)
      VALUES (${IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'signed@example.test'}, ${'Signed'}, ${null}),
             (${DELETED_IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'deleted@example.test'}, ${'Deleted'}, ${null})
    `);
    const hash = (token: string) =>
      createHash('sha256').update(`${AUTH_SECRET}\0${token}`).digest('hex');
    await setup.sqlClient.run(sql`
      INSERT INTO idp_sessions (id, created_at, updated_at, user_id, token_hash, expires_at, deleted_at)
      VALUES (${'sess-1'}, ${NOW_ISO}, ${NOW_ISO}, ${IDP_USER_ID}, ${hash(SESSION_TOKEN)}, ${EXPIRES_ISO}, ${null}),
             (${'sess-2'}, ${NOW_ISO}, ${NOW_ISO}, ${DELETED_IDP_USER_ID}, ${hash(DELETED_SESSION_TOKEN)}, ${EXPIRES_ISO}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
      VALUES (${'ea-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'idp'}, ${IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null}),
             (${'ea-2'}, ${NOW_ISO}, ${NOW_ISO}, ${DELETED_ID}, ${'idp'}, ${DELETED_IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null})
    `);
    await setup.sqlClient.run(sql`
      INSERT INTO profile_account_privacy (id, created_at, updated_at, owner_id, deletion_at, deleted_at)
      VALUES (${DELETED_ID}, ${NOW_ISO}, ${NOW_ISO}, ${DELETED_ID}, ${NOW_ISO}, ${null})
    `);
  } finally {
    await setup.sqlClient.disconnect();
  }
}

const counters = { id: 0, mut: 0 };

type VerdictSummary = {
  readonly mutationId: string;
  readonly status: string;
  readonly code?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseMutationResponse(value: unknown): {
  readonly verdicts: readonly VerdictSummary[];
} {
  if (!isRecord(value) || !Array.isArray(value['verdicts'])) {
    throw new Error('expected { verdicts: [...] }');
  }
  const verdicts: VerdictSummary[] = [];
  for (const item of value['verdicts']) {
    if (
      !isRecord(item) ||
      typeof item['mutationId'] !== 'string' ||
      typeof item['status'] !== 'string'
    ) {
      throw new Error('expected verdict object');
    }
    verdicts.push({
      mutationId: item['mutationId'],
      status: item['status'],
      ...(typeof item['code'] === 'string' ? { code: item['code'] } : {}),
    });
  }
  return { verdicts };
}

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

async function postMutations(
  server: Awaited<ReturnType<typeof bootServer>>,
  args: {
    readonly deviceId: string;
    readonly bearerToken?: string;
    readonly mutations: readonly {
      readonly name: string;
      readonly args: Record<string, unknown>;
    }[];
  }
) {
  const res = await server.request('https://api.example.test/api/mutations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': args.deviceId,
      ...(args.bearerToken === undefined
        ? {}
        : { authorization: `Bearer ${args.bearerToken}` }),
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: args.mutations.map((m) => {
        counters.mut += 1;
        return {
          id: `mut-tail-${String(counters.mut)}`,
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
  expect(res.status).toBe(200);
  return parseMutationResponse(await res.json());
}

await migrateAndSeed();

const sharedMetrics: SaveMetrics = { statements: [], waves: 0 };
const warmServer = await bootServer(sharedMetrics);
await postMutations(warmServer, {
  deviceId: SIGNED_IN_DEVICE_ID,
  bearerToken: SESSION_TOKEN,
  mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
});

function resetMetrics(metrics: SaveMetrics): void {
  metrics.statements.length = 0;
  metrics.waves = 0;
}

test('signed-in saves prefetch account privacy in wave 1, cache across batches, and still reject deleted accounts', async () => {
  resetMetrics(sharedMetrics);
  const single = await postMutations(warmServer, {
    deviceId: SIGNED_IN_DEVICE_ID,
    bearerToken: SESSION_TOKEN,
    mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
  });
  expect(single.verdicts.map((v) => v.status)).toEqual(['applied']);
  const privacy = sharedMetrics.statements.filter((s) =>
    s.sql.includes('profile_account_privacy')
  );
  const claim = sharedMetrics.statements.find((s) =>
    s.sql.includes('sync_engine_mutations_applied')
  );
  expect(privacy).toHaveLength(1);
  expect(privacy[0]?.wave).toBe(claim?.wave);

  resetMetrics(sharedMetrics);
  const batch = await postMutations(warmServer, {
    deviceId: SIGNED_IN_DEVICE_ID,
    bearerToken: SESSION_TOKEN,
    mutations: [
      { name: 'ensureProfile', args: {} },
      { name: 'ensureDevice', args: DEVICE_ARGS },
    ],
  });
  expect(batch.verdicts.map((v) => v.status)).toEqual(['applied', 'applied']);
  expect(
    sharedMetrics.statements.filter((s) =>
      s.sql.includes('profile_account_privacy')
    )
  ).toHaveLength(1);

  resetMetrics(sharedMetrics);
  const deletedRes = await postMutations(warmServer, {
    deviceId: DELETED_DEVICE_ID,
    bearerToken: DELETED_SESSION_TOKEN,
    mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
  });
  expect(deletedRes.verdicts).toEqual([
    expect.objectContaining({ status: 'rejected', code: 'account_deleted' }),
  ]);
  expect(
    sharedMetrics.statements.filter((s) =>
      s.sql.includes('profile_account_privacy')
    )
  ).toHaveLength(1);
});

test('real guest saves prefetch account privacy once in wave 1 and skip population_users fencing', async () => {
  resetMetrics(sharedMetrics);
  const guestBatch = await postMutations(warmServer, {
    deviceId: GUEST_DEVICE_ID,
    mutations: [
      { name: 'startSpace', args: { spaceId: SPACE_ID } },
      { name: 'ensureProfile', args: {} },
    ],
  });
  expect(guestBatch.verdicts.map((v) => v.status)).toEqual([
    'applied',
    'applied',
  ]);
  const guestPrivacy = sharedMetrics.statements.filter((s) =>
    s.sql.includes('profile_account_privacy')
  );
  const guestClaim = sharedMetrics.statements.find((s) =>
    s.sql.includes('sync_engine_mutations_applied')
  );
  expect(guestPrivacy).toHaveLength(1);
  expect(guestPrivacy[0]?.wave).toBe(1);
  expect(guestClaim?.wave).toBe(2);
  expect(
    sharedMetrics.statements.filter((s) => s.sql.includes('population_users'))
  ).toEqual([]);

  resetMetrics(sharedMetrics);
  const nextSave = await postMutations(warmServer, {
    deviceId: GUEST_DEVICE_ID,
    mutations: [{ name: 'ensureProfile', args: {} }],
  });
  expect(nextSave.verdicts.map((v) => v.status)).toEqual(['applied']);
  const claimWave = sharedMetrics.statements.find((s) =>
    s.sql.includes('sync_engine_mutations_applied')
  )?.wave;
  expect(claimWave).toBe(1);
});

test('cold-isolate POST /api/mutations skips client_config for public no-policy saves, reads it once for policy-checked saves, and POST /api/query skips privacy prefetch', async () => {
  const coldMetrics: SaveMetrics = { statements: [], waves: 0 };
  const coldServer = await bootServer(coldMetrics);
  const coldRes = await postMutations(coldServer, {
    deviceId: SIGNED_IN_DEVICE_ID,
    bearerToken: SESSION_TOKEN,
    mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
  });
  expect(coldRes.verdicts.map((v) => v.status)).toEqual(['applied']);
  expect(
    coldMetrics.statements.filter((s) => s.sql.includes('FROM client_config'))
  ).toHaveLength(0);

  resetMetrics(coldMetrics);
  const policyRes = await postMutations(coldServer, {
    deviceId: SIGNED_IN_DEVICE_ID,
    bearerToken: SESSION_TOKEN,
    mutations: [
      {
        name: 'startSpace',
        args: { spaceId: '99999999-9999-4999-8999-999999999902' },
      },
    ],
  });
  expect(policyRes.verdicts.map((v) => v.status)).toEqual(['applied']);
  expect(
    coldMetrics.statements.filter((s) => s.sql.includes('FROM client_config'))
  ).toHaveLength(1);

  resetMetrics(sharedMetrics);
  const queryRes = await warmServer.request(
    'https://api.example.test/api/query',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': SIGNED_IN_DEVICE_ID,
        authorization: `Bearer ${SESSION_TOKEN}`,
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name: 'ownDevices', params: {} }] }),
    }
  );
  expect(queryRes.status).toBe(200);
  expect(
    sharedMetrics.statements.filter((s) =>
      s.sql.includes('profile_account_privacy')
    )
  ).toEqual([]);
});

test('confirmAccountDeletion invalidates the cached account privacy read for a subsequent mutation in the same batch', async () => {
  const metrics: SaveMetrics = { statements: [], waves: 0 };
  const server = await bootServer(metrics);
  const res = await postMutations(server, {
    deviceId: SIGNED_IN_DEVICE_ID,
    bearerToken: SESSION_TOKEN,
    mutations: [
      { name: 'confirmAccountDeletion', args: { confirmed: true } },
      { name: 'ensureDevice', args: DEVICE_ARGS },
    ],
  });
  expect(res.verdicts.map((v) => ({ status: v.status, code: v.code }))).toEqual(
    [
      { status: 'applied', code: undefined },
      { status: 'rejected', code: 'account_deleted' },
    ]
  );
});
