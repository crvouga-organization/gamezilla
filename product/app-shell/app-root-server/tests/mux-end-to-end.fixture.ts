import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { PubSubMuxAuthRevoked } from '@platform/pubsub-shared/interface';
import {
  type HubSocket,
  PubSubHub,
} from '@platform/pubsub-websocket-server/hub';
import type {
  HubMuxIdentity,
  HubMuxRebindOutcome,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import { createMemoryHubStore } from '@platform/pubsub-websocket-server/memory-hub-store';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import type { SocketHandlers } from '@platform/pubsub-websocket-shared/socket';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncHttpClient } from '@platform/sync-engine-client/sync-http-client';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import type { MutationRequestItem } from '@platform/sync-engine-shared/v2';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { composeSubs } from '@product/app-module-shared/compose';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import {
  createServer,
  verifyServerSession,
} from '@product/app-root-server/create-server';
import { createAppMuxHandler } from '@product/app-root-server/mux-dispatch';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import * as z from 'zod';

const ALICE_ID = 'acct-alice';
const ALICE_DEVICE = '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10';
const ALICE_IDENTITY: HubMuxIdentity = {
  actorId: ALICE_ID,
  deviceId: ALICE_DEVICE,
  accountId: ALICE_ID,
};
const AT = '1970-01-01T00:00:01.000Z';

type TokenStatus = 'ok' | 'expired' | 'revoked';
type CallRecord = { readonly path: string; readonly auth: string | null };
type SocketRecord = {
  readonly connId: string;
  readonly closes: { readonly code: number; readonly reason: string }[];
  readonly handlers: SocketHandlers;
  closed: boolean;
};

export type MuxOptions = {
  readonly initialToken?: string | null;
  readonly upgradeIncludesToken?: boolean;
  readonly refreshToken?: () => Promise<string | null>;
  readonly onDispatch?: (request: Request) => Promise<Response | undefined>;
  readonly onVerify?: (
    token: string,
    defaultVerify: () => Promise<HubMuxRebindOutcome>
  ) => Promise<HubMuxRebindOutcome>;
};

const addNote = defineMutation({
  name: 'ensureDevice',
  args: z.object({ id: z.string(), body: z.string() }).strict(),
  async run(ctx, { id, body }) {
    await ctx.tx.run(sql`
      INSERT INTO mux_notes (id, created_at, updated_at, deleted_at, owner_id, body)
      VALUES (${id}, ${AT}, ${AT}, NULL, ${ALICE_ID}, ${body}) ON CONFLICT (id) DO NOTHING
    `);
  },
});

const listNotes = defineQuery({
  name: 'listNotes',
  hydrates: ['mux_notes'],
  params: z.object({}).strict(),
  async run(ctx) {
    const rows = await ctx.db.query(
      sql<{
        readonly id: string;
        readonly owner_id: string;
        readonly body: string;
      }>`SELECT id, owner_id, body FROM mux_notes ORDER BY id`
    );
    return { mux_notes: rows };
  },
});

export const makeMutation = (
  id: string,
  seq: number,
  body: string
): MutationRequestItem => ({
  id,
  clientId: 'client-alice',
  seq,
  name: 'ensureDevice',
  args: JSON.stringify({ id: `note-${id}`, body }),
  createdAt: AT,
  originTraceparent: null,
});

const bearerOf = (req: Request): string => {
  const auth = req.headers.get('Authorization');
  return auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
};

async function openMuxDatabase() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileSqliteSchema(
    db,
    registerTables([...CLIENT_CONFIG_TABLES, ...AUTH_TABLES])
  );
  await reconcileOutbox(db);
  await db.run(
    sql`CREATE TABLE IF NOT EXISTS mux_notes (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, owner_id TEXT NOT NULL, body TEXT NOT NULL)`
  );
  await db.run(
    sql`CREATE TABLE IF NOT EXISTS billing_subscriptions (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, account_id TEXT NOT NULL, provider TEXT NOT NULL, provider_subscription_id TEXT NOT NULL, price_key TEXT NOT NULL, currency TEXT, unit_amount_minor INTEGER, price_version TEXT, provider_price_id TEXT, status TEXT NOT NULL, current_period_end TEXT, cancel_at_period_end INTEGER NOT NULL DEFAULT 0, canceled_at TEXT, disputed_at TEXT, credit_cents INTEGER NOT NULL DEFAULT 0, confirmed_at TEXT, read_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at) VALUES (${ALICE_ID}, ${AT}, ${AT}, 0, NULL)`
  );
  await db.run(
    sql`INSERT INTO auth_account_devices (id, created_at, updated_at, user_id, device_id) VALUES ('link-alice', ${AT}, ${AT}, ${ALICE_ID}, ${ALICE_DEVICE})`
  );
  return db;
}

function buildTestServer(
  db: SqlClientImplBunSqlite,
  tokenState: Map<string, TokenStatus>
) {
  const adapters = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  return createServer(
    {
      clock: adapters.clock,
      timers: adapters.timers,
      createId: adapters.createId,
      random: () => 0.5,
      seed: 1n,
      openSqlClient: async () => ({
        connect: async () => undefined,
        disconnect: async () => undefined,
        query: (q) => db.query(q),
        run: (q) => db.run(q),
        prepare: (q) => db.prepare(q),
        transaction: (fn, mode) => db.transaction(fn, mode),
      }),
      events: createInMemoryPubSub({ logger: createNoopLogger() }),
      kv: null,
      edgeCache: { match: async () => undefined, put: async () => undefined },
      blob: new ObjectStoreImplInMemory(),
      billing: null,
      secrets: new RecordSecretStore({ AUTH_SECRET: 's'.repeat(48) }),
      auth: {
        provider: 'test',
        create: async () => ({
          signInMethods: [],
          revokeProviderToken: async () => 'unavailable',
          server: {
            provider: 'test',
            verifySessionToken: async (token) =>
              verifiedAccount(tokenState, token),
            getUser: async () => null,
            deleteUser: async () => undefined,
          },
        }),
      },
      moderation: shippedModerationRules(),
      protection: 'standard',
      adminAccountIds: [],
      featureFlags: {},
      serverUrl: 'https://api.example.test',
      skipDatabaseUrlPolicy: true,
      fetch: async () => new Response(null, { status: 204 }),
    },
    {
      app: composeMuxApp(),
      servers: composeSubServers([]),
    }
  );
}

function makeDispatcher(
  server: { fetch: (req: Request) => Promise<Response> | Response },
  tokenState: Map<string, TokenStatus>,
  state: {
    readonly calls: CallRecord[];
    readonly obsFull: () => boolean;
    readonly onDispatch?: MuxOptions['onDispatch'];
  }
) {
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    state.calls.push({ path, auth: request.headers.get('Authorization') });
    const intercepted = await state.onDispatch?.(request);
    if (intercepted !== undefined) return intercepted;
    if (path === '/api/observatory-live/heartbeat') {
      return Response.json(
        state.obsFull() ? { watched: false, full: true } : { watched: false }
      );
    }
    if (path === '/api/observatory-live/end') {
      return new Response(null, { status: 204 });
    }
    if (path === '/api/query' || path === '/api/mutations') {
      const status = tokenState.get(bearerOf(request));
      if (status === 'revoked' || status === 'expired') {
        return Response.json({ reason: status }, { status: 401 });
      }
    }
    return server.fetch(request);
  };
}

function openLoopbackSocket(
  url: string,
  handlers: SocketHandlers,
  ctx: {
    readonly hub: PubSubHub;
    readonly hubTokens: Map<string, string>;
    readonly socketsById: Map<string, HubSocket>;
    readonly records: SocketRecord[];
    readonly pushFlush: (p: Promise<void>) => void;
  }
) {
  const connId = `conn-${String(ctx.records.length + 1)}`;
  const record: SocketRecord = { connId, closes: [], handlers, closed: false };
  ctx.records.push(record);
  const serverWs: HubSocket = {
    send: (raw) => {
      if (!record.closed) handlers.onMessage(raw);
    },
    close: (code, reason) => {
      record.closes.push({ code, reason });
      if (record.closed) return;
      record.closed = true;
      void ctx.hub.close(connId);
      handlers.onClose(code);
    },
  };
  ctx.socketsById.set(connId, serverWs);
  const upgradeToken = new URL(url).searchParams.get('token');
  if (upgradeToken) ctx.hubTokens.set(connId, upgradeToken);
  queueMicrotask(() => {
    handlers.onOpen();
    void ctx.hub.open(connId, [`user:${ALICE_ID}`], {
      mux: true,
      identity: ALICE_IDENTITY,
    });
  });
  return {
    send: (raw: string) => ctx.pushFlush(ctx.hub.message(connId, raw)),
    close: () => {
      if (record.closed) return;
      record.closed = true;
      void ctx.hub.close(connId);
      handlers.onClose(1000);
    },
  };
}

function createMuxState(options: MuxOptions) {
  return {
    time: createHarnessClock({ startMs: 1_000 }),
    tokenState: new Map<string, TokenStatus>([
      ['tok-1', 'ok'],
      ['tok-2', 'ok'],
      ['tok-3', 'ok'],
      ['tok-fresh', 'ok'],
      ['tok-revoked', 'revoked'],
    ]),
    hubTokens: new Map<string, string>(),
    socketsById: new Map<string, HubSocket>(),
    socketRecords: new Array<SocketRecord>(),
    httpCalls: new Array<CallRecord>(),
    dispatchCalls: new Array<CallRecord>(),
    telemetry: new Array<{
      readonly signal: string;
      readonly payload: unknown;
    }>(),
    revokedEvents: new Array<PubSubMuxAuthRevoked>(),
    obsFullCount: 0,
    currentToken: initialToken(options),
    obsHeartbeatFull: false,
    inFlight: Promise.resolve(),
  };
}

type MuxState = ReturnType<typeof createMuxState>;

function createMuxHub(
  server: Awaited<ReturnType<typeof buildTestServer>>,
  state: MuxState,
  options: MuxOptions
) {
  const routeDispatch = makeDispatcher(server, state.tokenState, {
    calls: state.dispatchCalls,
    obsFull: () => state.obsHeartbeatFull,
    onDispatch: options.onDispatch,
  });
  const hub = new PubSubHub({
    store: createMemoryHubStore(),
    socket: (connId) => state.socketsById.get(connId) ?? null,
    logger: createNoopLogger(),
    now: state.time.clock.now,
    mux: createAppMuxHandler({
      tokenFor: (connId) => state.hubTokens.get(connId),
      setToken: (connId, token) => void state.hubTokens.set(connId, token),
      deleteToken: (connId) => void state.hubTokens.delete(connId),
      dispatch: routeDispatch,
      verifySession: (identity, token) => {
        const check = () => verifyServerSession(server, identity, token);
        return options.onVerify ? options.onVerify(token, check) : check();
      },
      ingestTelemetry: async (signal, payload) => {
        state.telemetry.push({ signal, payload });
        return 200;
      },
    }),
    onMuxForget: (connId) => void state.hubTokens.delete(connId),
  });
  return { hub, routeDispatch };
}

function createMuxClients(
  hub: PubSubHub,
  routeDispatch: (req: Request) => Promise<Response>,
  state: MuxState,
  options: MuxOptions
) {
  const pubsub = createWebSocketPubSub({
    url: 'wss://api.example.test/api/pubsub',
    credentials: async () =>
      options.upgradeIncludesToken !== false && state.currentToken !== null
        ? { token: state.currentToken, anonId: ALICE_DEVICE }
        : { anonId: ALICE_DEVICE },
    openSocket: (url, handlers) =>
      openLoopbackSocket(url, handlers, {
        hub,
        hubTokens: state.hubTokens,
        socketsById: state.socketsById,
        records: state.socketRecords,
        pushFlush: (p) => {
          state.inFlight = state.inFlight.then(
            () => p,
            () => p
          );
        },
      }),
    timers: state.time.timers,
    random: () => 0.5,
    logger: createNoopLogger(),
    keepaliveMs: 60_000,
  });
  pubsub.mux?.onAuthRevoked((event) => state.revokedEvents.push(event));
  pubsub.mux?.onObsFull(() => {
    state.obsFullCount += 1;
  });
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://api.example.test',
    fetchFn: async (input, init) => {
      const req = new Request(input, init);
      state.httpCalls.push({
        path: new URL(req.url).pathname,
        auth: req.headers.get('Authorization'),
      });
      return routeDispatch(req);
    },
    auth: {
      getAccountId: () => ALICE_ID,
      getDeviceId: () => ALICE_DEVICE,
      getSessionToken: () => state.currentToken,
    },
    getFreshAuthToken: options.refreshToken,
    getMux: () => pubsub.mux,
    timers: state.time.timers,
    now: state.time.clock.now,
  });
  return { pubsub, client };
}

export async function createMuxWorld(options: MuxOptions = {}) {
  const db = await openMuxDatabase();
  const state = createMuxState(options);
  const server = await buildTestServer(db, state.tokenState);
  const { hub, routeDispatch } = createMuxHub(server, state, options);
  const { pubsub, client } = createMuxClients(
    hub,
    routeDispatch,
    state,
    options
  );
  return {
    pubsub,
    client,
    socketRecords: state.socketRecords,
    httpCalls: state.httpCalls,
    dispatchCalls: state.dispatchCalls,
    telemetry: state.telemetry,
    revokedEvents: state.revokedEvents,
    hubTokens: state.hubTokens,
    waitConnected: async () => {
      for (let i = 0; i < 50 && !pubsub.mux?.isEnabled(); i += 1) {
        await Promise.resolve();
      }
      if (!pubsub.mux?.isEnabled()) throw new Error('mux did not connect');
    },
    countNotes: async () =>
      (
        await db.query(
          sql<{
            readonly count: number;
          }>`SELECT COUNT(*) AS count FROM mux_notes`
        )
      )[0]?.count ?? 0,
    expireToken: (token: string) => void state.tokenState.set(token, 'expired'),
    setToken: (token: string | null) => {
      state.currentToken = token;
    },
    setObsHeartbeatFull: (full: boolean) => {
      state.obsHeartbeatFull = full;
    },
    obsFullCount: () => state.obsFullCount,
    flushHub: () => state.inFlight,
    [Symbol.asyncDispose]: async () => {
      pubsub.close();
      await db.disconnect();
    },
  };
}

function initialToken(options: MuxOptions): string | null {
  return options.initialToken ?? 'tok-1';
}
function verifiedAccount(tokenState: Map<string, TokenStatus>, token: string) {
  return tokenState.get(token) !== 'ok'
    ? null
    : {
        externalUserId: 'ext-alice',
        accountId: ALICE_ID,
        email: null,
        expiresAt: new Date(60_000),
        authenticatedAt: new Date(1_000),
        linkedAccount: { accountId: ALICE_ID, deleted: false },
      };
}

function composeMuxApp() {
  return composeSubs([
    {
      name: 'mux-test',
      tables: [],
      topicMap: {},
      queries: [listNotes],
      mutations: async () => [addNote],
    },
  ]);
}
