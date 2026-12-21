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
import { LEDGER_QUOTA_ACTIONS } from '@libs/permissions-shared-ts/permission-catalog';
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSaveResponse(value: unknown): {
  readonly verdicts: readonly string[];
  readonly topicPushSeqs: Readonly<Record<string, string>>;
} {
  if (!isRecord(value) || !Array.isArray(value['verdicts'])) {
    throw new Error('expected { verdicts: [...] }');
  }
  const verdicts: string[] = [];
  for (const item of value['verdicts']) {
    if (!isRecord(item) || typeof item['status'] !== 'string') {
      throw new Error('expected verdict status');
    }
    verdicts.push(item['status']);
  }
  const topicPushSeqs: Record<string, string> = {};
  if (isRecord(value['topicPushSeqs'])) {
    for (const [key, seq] of Object.entries(value['topicPushSeqs'])) {
      if (typeof seq === 'string') topicPushSeqs[key] = seq;
    }
  }
  return { verdicts, topicPushSeqs };
}

const NOW_ISO = '2026-12-21T08:00:00.000Z';
const EXPIRES_ISO = '2026-12-28T08:00:00.000Z';
const AUTH_SECRET = 'b'.repeat(48);
const SIGNED_IN_ID = '33333333-3333-4333-8333-333333333331';
const SIGNED_IN_DEVICE_ID = '44444444-4444-4444-8444-444444444441';
const OTHER_ID = '55555555-5555-4555-8555-555555555551';
const GUEST_ID = '11111111-1111-4111-8111-111111111112';
const GUEST_DEVICE_ID = '22222222-2222-4222-8222-222222222223';
const COLD_GUEST_ID = '66666666-6666-4666-8666-666666666661';
const COLD_GUEST_DEVICE_ID = '88888888-8888-4888-8888-888888888881';
const IDP_USER_ID = '77777777-7777-4777-8777-777777777771';
const SESSION_TOKEN = 'fast-path-signed-in-token-1234567890';
const SPACE_HOSTED = '99999999-9999-4999-8999-999999999911';
const SPACE_NEW_SIGNED_IN = '99999999-9999-4999-8999-999999999912';
const SPACE_NEW_GUEST = '99999999-9999-4999-8999-999999999913';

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
  dataDir: mkdtempSync(join(tmpdir(), 'pg-save-fast-path-')),
});

afterAll(async () => {
  await pg.stop();
});

type WaveMeter = {
  txCount: number;
  inSaveTx: boolean;
  saveTxWaves: number;
  preSaveStatements: string[];
};

function trackSaveWaves(inner: SqlClient, meter: WaveMeter): SqlClient {
  let inFlight = 0;
  const track = <T>(exec: () => Promise<T>): Promise<T> => {
    if (!meter.inSaveTx) return exec();
    if (inFlight === 0) meter.saveTxWaves += 1;
    inFlight += 1;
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
      query: (q) => track(() => client.query(q)),
      run: (q) => track(() => client.run(q)),
      transaction: (fn, mode) => client.transaction(fn, mode),
    });
  return propagateRequestMeta(inner, {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => {
      if (meter.txCount === 0) meter.preSaveStatements.push(q.sql);
      return inner.query(q);
    },
    run: (q) => {
      if (meter.txCount === 0) meter.preSaveStatements.push(q.sql);
      return inner.run(q);
    },
    transaction: async (fn, mode) => {
      meter.txCount += 1;
      const isSaveTx = meter.txCount === 1;
      if (isSaveTx) meter.inSaveTx = true;
      try {
        return await inner.transaction((tx) => fn(wrapTx(tx)), mode);
      } finally {
        if (isSaveTx) meter.inSaveTx = false;
      }
    },
  });
}

const noopRooms: Parameters<typeof appSubServers>[0]['rooms'] = {
  read: () => Promise.resolve({}),
  hasAuthority: () => Promise.resolve(false),
  setAvailability: () => Promise.resolve(undefined),
  send: () => Promise.resolve({ ok: true as const, state: {} }),
  disconnect: () => Promise.resolve(undefined),
  sendAndDisconnect: () => Promise.resolve({ ok: true as const, state: {} }),
  eraseIdentity: () => Promise.resolve(undefined),
};

async function seedAuthRows(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
    VALUES (${GUEST_ID}, ${NOW_ISO}, ${NOW_ISO}, ${true}, ${null}),
           (${COLD_GUEST_ID}, ${NOW_ISO}, ${NOW_ISO}, ${true}, ${null}),
           (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
           (${OTHER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_devices (id, created_at, updated_at, user_id, platform, device_model_name, last_seen_at, deleted_at)
    VALUES (${GUEST_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${GUEST_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null}),
           (${COLD_GUEST_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${COLD_GUEST_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null}),
           (${SIGNED_IN_DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO idp_users (id, created_at, updated_at, email, name, deleted_at)
    VALUES (${IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'fast@example.test'}, ${'Fast'}, ${null})
  `);
  const hash = createHash('sha256')
    .update(`${AUTH_SECRET}\0${SESSION_TOKEN}`)
    .digest('hex');
  await db.run(sql`
    INSERT INTO idp_sessions (id, created_at, updated_at, user_id, token_hash, expires_at, deleted_at)
    VALUES (${'sess-fast'}, ${NOW_ISO}, ${NOW_ISO}, ${IDP_USER_ID}, ${hash}, ${EXPIRES_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
    VALUES (${'ea-fast'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'idp'}, ${IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null})
  `);
}

async function seedSpaceAndGameRows(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id, host_account_id, visibility, created_at)
    VALUES (${SPACE_HOSTED}, ${SIGNED_IN_DEVICE_ID}, ${SIGNED_IN_ID}, ${SIGNED_IN_ID}, ${'public'}, ${NOW_ISO})
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, created_at, created_by_account_id, joined, participation_revision)
    VALUES (${'su-fast'}, ${SPACE_HOSTED}, ${SIGNED_IN_ID}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${true}, ${0})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, created_at)
    VALUES (${'g-fast'}, ${SIGNED_IN_ID}, ${OTHER_ID}, ${'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'}, ${''}, ${0}, ${SIGNED_IN_ID}, ${'ongoing'}, ${null}, ${NOW_ISO})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, owner_id, game_id)
    VALUES (${'mp-fast-1'}, ${SIGNED_IN_ID}, ${'g-fast'}),
           (${'mp-fast-2'}, ${OTHER_ID}, ${'g-fast'})
  `);
}

async function seedDatabase(): Promise<void> {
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
    await seedAuthRows(setup.sqlClient);
    await seedSpaceAndGameRows(setup.sqlClient);
  } finally {
    await setup.sqlClient.disconnect();
  }
}

const counters = { id: 0, mut: 0 };

async function bootServer(meter: WaveMeter) {
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse(NOW_ISO),
  });
  const env: ServerEnv = {
    clock,
    timers,
    createId: () => `fp-${String(++counters.id)}`,
    random: () => 0.5,
    seed: 1n,
    openSqlClient: async (opts) => {
      const opened = await openRequestDb(pg.url, appPostgresDbScope(), {
        now: clock.now,
        ...(opts?.connections === undefined
          ? {}
          : { connections: opts.connections }),
        ...(opts?.expectedReads === undefined
          ? {}
          : { expectedReads: opts.expectedReads }),
      });
      return trackSaveWaves(opened.sqlClient, meter);
    },
    events: {
      publish: () => Promise.resolve(undefined),
      subscribe: () => () => undefined,
      status: () => 'connected',
      onStatus: () => () => undefined,
      close: () => undefined,
    },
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

type SaveRequestArgs = {
  readonly deviceId: string;
  readonly bearerToken?: string;
  readonly mutations: readonly {
    readonly name: string;
    readonly args: Record<string, unknown>;
  }[];
};

function buildSaveRequest(args: SaveRequestArgs): Request {
  return new Request('https://api.example.test/api/mutations', {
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
          id: `mut-fp-${String(counters.mut)}`,
          name: m.name,
          args: JSON.stringify(m.args),
          clientId: 'client-fp',
          seq: counters.mut,
          createdAt: NOW_ISO,
          originTraceparent: null,
        };
      }),
    }),
  });
}

async function sendSave(
  server: Awaited<ReturnType<typeof bootServer>>,
  meter: WaveMeter,
  args: SaveRequestArgs
) {
  meter.txCount = 0;
  meter.inSaveTx = false;
  meter.saveTxWaves = 0;
  meter.preSaveStatements.length = 0;
  const background: Promise<unknown>[] = [];
  const res = await server.fetch(
    buildSaveRequest(args),
    {},
    {
      waitUntil: (work: Promise<unknown>) => {
        background.push(work);
      },
      passThroughOnException: () => undefined,
      props: {},
    }
  );
  expect(res.status).toBe(200);
  const body = parseSaveResponse(await res.json());
  await Promise.allSettled(background);
  return {
    verdicts: body.verdicts,
    topicPushSeqs: body.topicPushSeqs,
    saveTxWaves: meter.saveTxWaves,
    preSaveStatements: [...meter.preSaveStatements],
  };
}

await seedDatabase();

function createMeter(): WaveMeter {
  return {
    txCount: 0,
    inSaveTx: false,
    saveTxWaves: 0,
    preSaveStatements: [],
  };
}

test('cold-isolate saves skip blocking client_config materialization and seal ensureProfile on wave 3 without an auth hint', async () => {
  const meter = createMeter();
  const server = await bootServer(meter);
  const coldProfile = await sendSave(server, meter, {
    deviceId: COLD_GUEST_DEVICE_ID,
    mutations: [{ name: 'ensureProfile', args: {} }],
  });
  expect(coldProfile.verdicts).toEqual(['applied']);
  expect(coldProfile.preSaveStatements).toEqual([]);
  expect(coldProfile.saveTxWaves).toBeLessThanOrEqual(3);
  expect(Object.keys(coldProfile.topicPushSeqs)).toContain(
    `user:${COLD_GUEST_ID}`
  );
});

async function sendSignedIn(
  server: Awaited<ReturnType<typeof bootServer>>,
  meter: WaveMeter,
  name: string,
  args: Record<string, unknown>
) {
  return sendSave(server, meter, {
    deviceId: SIGNED_IN_DEVICE_ID,
    bearerToken: SESSION_TOKEN,
    mutations: [{ name, args }],
  });
}

test('warm-isolate signed-in saves confirm profile, multiplayer commands, and space start/stop in 2 waves', async () => {
  const meter = createMeter();
  const server = await bootServer(meter);
  for (const [name, args] of [
    ['ensureDevice', DEVICE_ARGS],
    ['ensureProfile', {}],
    [
      'playMultiplayerMove',
      {
        spaceId: SPACE_HOSTED,
        gameId: 'g-fast',
        requestId: 'req-move-1',
        revision: 0,
        uci: 'e2e4',
      },
    ],
    [
      'settleMultiplayerClock',
      {
        spaceId: SPACE_HOSTED,
        gameId: 'g-fast',
        requestId: 'req-settle-1',
      },
    ],
    ['stopSpace', { spaceId: SPACE_HOSTED }],
    ['startSpace', { spaceId: SPACE_NEW_SIGNED_IN }],
  ] as const) {
    const res = await sendSignedIn(server, meter, name, args);
    expect(res.verdicts).toEqual(['applied']);
    expect(res.saveTxWaves).toBeLessThanOrEqual(2);
    if (name === 'playMultiplayerMove') {
      expect(Object.keys(res.topicPushSeqs)).toContain(`room:${SPACE_HOSTED}`);
    }
  }
});

test('warm-isolate guest saves confirm space lifecycle in 2 waves, consumeQuota in 3 waves, and [startSpace, ensureProfile] in 4 waves', async () => {
  const meter = createMeter();
  const server = await bootServer(meter);
  const cases: readonly (readonly [string, Record<string, unknown>, number])[] =
    [
      ['ensureDevice', DEVICE_ARGS, 2],
      [
        'consumeQuota',
        {
          id: 'quota-fp-1',
          quota: LEDGER_QUOTA_ACTIONS[0],
          idempotencyKey: 'ik-fp-1',
          amount: 1,
        },
        3,
      ],
      ['joinSpace', { spaceId: SPACE_NEW_SIGNED_IN }, 2],
      ['markSpaceJoinAnnounced', { spaceId: SPACE_NEW_SIGNED_IN }, 2],
      ['leaveSpace', { spaceId: SPACE_NEW_SIGNED_IN }, 2],
    ];
  for (const [name, args, maxWaves] of cases) {
    const res = await sendSave(server, meter, {
      deviceId: GUEST_DEVICE_ID,
      mutations: [{ name, args }],
    });
    expect(res.verdicts).toEqual(['applied']);
    expect(res.saveTxWaves).toBeLessThanOrEqual(maxWaves);
  }
  const batch = await sendSave(server, meter, {
    deviceId: GUEST_DEVICE_ID,
    mutations: [
      { name: 'startSpace', args: { spaceId: SPACE_NEW_GUEST } },
      { name: 'ensureProfile', args: {} },
    ],
  });
  expect(batch.verdicts).toEqual(['applied', 'applied']);
  expect(batch.saveTxWaves).toBeLessThanOrEqual(4);
});
