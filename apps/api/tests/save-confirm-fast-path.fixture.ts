import { expect } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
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
import {
  DecideMultiplayerGame,
  MATCH_NOT_IN_ROOM,
} from '@product/game-matchmaking-shared/match-intent';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';

const NOW_ISO = '2026-12-21T08:00:00.000Z';
const EXPIRES_ISO = '2026-12-28T08:00:00.000Z';
const AUTH_SECRET = 'b'.repeat(48);
const SIGNED_IN_ID = '33333333-3333-4333-8333-333333333331';
export const SIGNED_IN_DEVICE_ID = '44444444-4444-4444-8444-444444444441';
const OTHER_ID = '55555555-5555-4555-8555-555555555551';
const GUEST_ID = '11111111-1111-4111-8111-111111111112';
export const GUEST_DEVICE_ID = '22222222-2222-4222-8222-222222222223';
export const COLD_GUEST_ID = '66666666-6666-4666-8666-666666666661';
export const COLD_GUEST_DEVICE_ID = '88888888-8888-4888-8888-888888888881';
const IDP_USER_ID = '77777777-7777-4777-8777-777777777771';
export const SESSION_TOKEN = 'fast-path-signed-in-token-1234567890';
export const SPACE_HOSTED = '99999999-9999-4999-8999-999999999911';
export const SPACE_NEW_SIGNED_IN = '99999999-9999-4999-8999-999999999912';
export const SPACE_NEW_GUEST = '99999999-9999-4999-8999-999999999913';

export const DEVICE_ARGS = {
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

export type WaveMeter = {
  txCount: number;
  inSaveTx: boolean;
  saveTxWaves: number;
  preSaveStatements: string[];
  saveTxStatements: string[];
  saveTxModes: (string | undefined)[];
  requestedConnections: (number | undefined)[];
};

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

function trackSaveWaves(inner: SqlClient, meter: WaveMeter): SqlClient {
  let inFlight = 0;
  const track = <T>(sqlText: string, exec: () => Promise<T>): Promise<T> => {
    if (!meter.inSaveTx) return exec();
    if (inFlight === 0) meter.saveTxWaves += 1;
    inFlight += 1;
    meter.saveTxStatements.push(sqlText);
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
      if (isSaveTx) {
        meter.inSaveTx = true;
        meter.saveTxModes.push(mode);
      }
      try {
        return await inner.transaction((tx) => fn(wrapTx(tx)), mode);
      } finally {
        if (isSaveTx) meter.inSaveTx = false;
      }
    },
  });
}

const noopRooms: Parameters<typeof appSubServers>[0]['rooms'] = {
  read: async () => ({}),
  hasAuthority: async () => false,
  setAvailability: async () => undefined,
  send: async (_topic, _id, payload) =>
    DecideMultiplayerGame.is(payload)
      ? {
          ok: false as const,
          error: {
            type: ROOM_ERROR_TYPE.conflict,
            reason: 'this game is unavailable',
            code: MATCH_NOT_IN_ROOM,
          },
        }
      : { ok: true as const, state: {} },
  disconnect: async () => undefined,
  sendAndDisconnect: async () => ({ ok: true as const, state: {} }),
  eraseIdentity: async () => undefined,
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

export async function startSaveFastPathDb() {
  const pg = await startEmulatesPostgres({
    port: await freePostgresPort(),
    dataDir: mkdtempSync(join(tmpdir(), 'pg-save-fast-path-')),
  });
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
  return pg;
}

const counters = { id: 0, mut: 0 };

export function createMeter(): WaveMeter {
  return {
    txCount: 0,
    inSaveTx: false,
    saveTxWaves: 0,
    preSaveStatements: [],
    saveTxStatements: [],
    saveTxModes: [],
    requestedConnections: [],
  };
}

export async function bootSaveFastPathServer(pgUrl: string, meter: WaveMeter) {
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
      meter.requestedConnections.push(opts?.connections);
      const opened = await openRequestDb(pgUrl, appPostgresDbScope(), {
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
      publish: async () => undefined,
      subscribe: () => () => undefined,
      status: () => 'connected',
      onStatus: () => () => undefined,
      close: () => undefined,
    },
    kv: null,
    blob: new ObjectStoreImplInMemory(),
    billing: null,
    secrets: createRecordSecretStore({
      DATABASE_URL: pgUrl,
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

export type SaveRequestArgs = {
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

export async function sendSave(
  server: Awaited<ReturnType<typeof bootSaveFastPathServer>>,
  meter: WaveMeter,
  args: SaveRequestArgs
) {
  meter.txCount = 0;
  meter.inSaveTx = false;
  meter.saveTxWaves = 0;
  meter.preSaveStatements.length = 0;
  meter.saveTxStatements.length = 0;
  meter.saveTxModes.length = 0;
  meter.requestedConnections.length = 0;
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
    saveTxStatements: [...meter.saveTxStatements],
    saveTxModes: [...meter.saveTxModes],
    requestedConnections: [...meter.requestedConnections],
  };
}

export async function sendSignedIn(
  server: Awaited<ReturnType<typeof bootSaveFastPathServer>>,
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

export async function postIdentity(
  server: Awaited<ReturnType<typeof bootSaveFastPathServer>>,
  path: string,
  headers: Record<string, string>,
  body: Record<string, unknown>
): Promise<void> {
  const bg: Promise<unknown>[] = [];
  const res = await server.fetch(
    new Request(`https://api.example.test${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    {},
    {
      waitUntil: (work: Promise<unknown>) => {
        bg.push(work);
      },
      passThroughOnException: () => undefined,
      props: {},
    }
  );
  expect(res.status).toBe(200);
  await Promise.allSettled(bg);
}
