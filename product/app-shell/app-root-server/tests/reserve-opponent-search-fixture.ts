import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { HubMuxIdentity } from '@platform/pubsub-websocket-server/hub-listen-only';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  getRequestReadScope,
  type RequestReadScope,
} from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import {
  type ReserveOpponentSearchSettings,
  reserveOpponentSearch,
} from '@product/app-root-server/reserve-opponent-search';
import { resolveSaveAuth } from '@product/app-root-server/resolve-save-auth';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import {
  CASE_NOW_MS,
  DEVICE_ID,
  identityFor,
} from '@product/permissions-shared/people';
import { uniqueTables } from '@product/permissions-shared/world';

const rules: GameRules = {
  id: 'counter',
  recognizes: (position) => position.startsWith('counter:'),
  initial: () => 'counter:0',
  play: () => null,
  legal: () => [],
  replay: () => 'counter:0',
  canWin: () => true,
  moves: () => [],
};
const turnGames = createTurnGames([
  {
    rules,
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counter/',
        notice: { side: String, ending: String, timeoutDraw: String },
      },
      history: { record: () => '' },
    },
  },
]);

export const preparation = {
  phase: 'prepare',
  requestId: `${CASE_NOW_MS}:original`,
  timeControl: 'counter/5+0',
  stakes: 'rated',
  spaceControl: { clientId: 'phone', token: 'private-phone-proof' },
} as const;

async function openServerDb(identity: HubMuxIdentity) {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...AUTH_TABLES, ...MULTIPLAYER_TABLES]))
  );
  await reconcileSqliteSchema(db, matchmakingSchema);
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileOutbox(db);
  await db.run(sql`CREATE TABLE billing_subscriptions (
    id TEXT, account_id TEXT, updated_at TEXT, deleted_at TEXT
  )`);
  await db.run(sql`CREATE TABLE spaces (
    id TEXT, host_member_id TEXT, deleted_at TEXT, stopped_at TEXT, ended_at TEXT
  )`);
  await db.run(sql`CREATE TABLE spaces_users (
    space_id TEXT, user_id TEXT, deleted_at TEXT
  )`);
  const anonymous = identity.accountId === null;
  await db.run(sql`INSERT INTO auth_users (id, is_anon)
    VALUES (${identity.actorId}, ${anonymous ? 1 : 0})`);
  if (anonymous) {
    await db.run(sql`INSERT INTO auth_devices (id, user_id)
      VALUES (${identity.deviceId}, ${identity.actorId})`);
  } else {
    await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'idp:idp-a'}, ${identity.actorId}, ${'idp'}, ${'idp-a'})`);
  }
  return db;
}

function unexpected(): never {
  throw new Error('Unexpected external request during preparation');
}

type Ports = ReturnType<typeof createHarnessAdapters>;

function reservationSession(ports: Ports) {
  let valid = true;
  const sessionAuth = new SessionAuth(
    {
      provider: 'idp',
      verifySessionToken: async () =>
        valid
          ? {
              externalUserId: 'idp-a',
              accountId: null,
              email: 'idp-a@example.test',
              expiresAt: new Date(CASE_NOW_MS + 60_000),
              authenticatedAt: new Date(CASE_NOW_MS),
            }
          : null,
      getUser: unexpected,
      deleteUser: unexpected,
    },
    ports
  );
  return {
    sessionAuth,
    revoke() {
      valid = false;
    },
  };
}

function serverSettings(db: SqlClient, ports: Ports) {
  const authorized: unknown[] = [];
  const scopes: (RequestReadScope | undefined)[] = [];
  const settings: ReserveOpponentSearchSettings = {
    resolveAuth: (request, tx, mutationNames) => {
      scopes.push(tx && getRequestReadScope(tx));
      return resolveSaveAuth(request, tx, {
        mutationNames: mutationNames ?? [],
      });
    },
    getSql: () => db,
    mutations: mutationRegistry([preparedOpponentSearchMutation]),
    now: ports.clock.now,
    createId: ports.createId,
    turnGames,
    authorizeMutation: async (ctx) => {
      authorized.push({
        name: ctx.name,
        actor: ctx.env.actorId,
        args: ctx.args,
      });
      await authorizeAppMutation(ctx);
    },
  };
  return { authorized, scopes, settings };
}

function reservationHttp(
  identity: HubMuxIdentity,
  db: SqlClient,
  ports: Ports,
  settings: ReserveOpponentSearchSettings
) {
  const { sessionAuth, revoke } = reservationSession(ports);
  const guest = identity.accountId === null;
  const request = (body: unknown = preparation) =>
    new Request('https://api.example.test/api/mutations', {
      method: 'POST',
      headers: {
        [ANON_ID_HEADER]: identity.deviceId,
        ...(guest ? {} : { Authorization: 'Bearer session' }),
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        'content-type': 'application/json',
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const send = (
    input: Request = request(),
    overrides: Partial<ReserveOpponentSearchSettings> = {},
    admitted: HubMuxIdentity = identity
  ) =>
    apiRequestAsyncLocalStorage.run(
      {
        ...ports,
        sqlClient: db,
        sessionAuth,
        objectStore: new ObjectStoreImplInMemory(),
        kv: {
          get: unexpected,
          put: unexpected,
          zap: unexpected,
          tx: unexpected,
        },
        secretStore: new RecordSecretStore({}),
        http: { fetch: unexpected },
      },
      () =>
        reserveOpponentSearch({ ...settings, ...overrides }, input, admitted)
    );
  return { request, send, revoke };
}

export async function openReservation(guest = false) {
  const { actorId, accountId } = identityFor(
    guest ? 'guest' : 'account without a subscription'
  );
  const identity = { actorId, accountId, deviceId: DEVICE_ID };
  const db = await openServerDb(identity);
  const ports = createHarnessAdapters({ seed: 42, startMs: CASE_NOW_MS });
  const { authorized, scopes, settings } = serverSettings(db, ports);
  const receipts = () =>
    db.query(sql<{ kind: string; result: string; owner_id: string }>`
    SELECT kind, result, owner_id FROM matchmaking_requests`);
  const publicEffects = () =>
    db.query(sql<{ effect: string }>`
    SELECT 'claim' AS effect FROM sync_engine_mutations_applied
    UNION ALL SELECT 'topic' FROM sync_engine_topic_seq
    UNION ALL SELECT 'wait' FROM matchmaking_waiting
    UNION ALL SELECT 'search' FROM chess_opponent_searches
    UNION ALL SELECT 'device' FROM chess_multiplayer_device_control
    UNION ALL SELECT 'outbox' FROM outbox_events
  `);
  return {
    identity,
    settings,
    ...reservationHttp(identity, db, ports, settings),
    scopes,
    authorized,
    receipts,
    publicEffects,
    clock: ports.clock,
    db,
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}
