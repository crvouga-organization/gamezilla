import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import {
  type HubSocket,
  MAX_MUX_SYNC_BYTES,
  PubSubHub,
  WS_CLOSE_AUTH_REVOKED,
} from '@platform/pubsub-websocket-server/hub';
import type { HubMuxIdentity } from '@platform/pubsub-websocket-server/hub-listen-only';
import { createMemoryHubStore } from '@platform/pubsub-websocket-server/memory-hub-store';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import { skipsLinkedSubscriptionPrefetch } from '@platform/sign-in-shared/linked-subscription-prefetch';
import {
  getRequestReadScope,
  type RequestReadScope,
} from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { composeSubs } from '@product/app-module-shared/compose';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import {
  createServer,
  verifyServerSession,
} from '@product/app-root-server/create-server';
import {
  createAppMuxHandler,
  extractMuxBearerToken,
} from '@product/app-root-server/mux-dispatch';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';

const ALICE_DEVICE = '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10';
const DELETED_DEVICE = '11111111-1111-4111-8111-111111111111';
const ALICE: HubMuxIdentity = {
  actorId: 'acct-alice',
  deviceId: ALICE_DEVICE,
  accountId: 'acct-alice',
};

const encodeFrame = (frame: Record<string, unknown>): string =>
  JSON.stringify(frame);

type FakeSocket = HubSocket & {
  readonly sent: string[];
  readonly closes: { readonly code: number; readonly reason: string }[];
  frames(): unknown[];
};

function fakeSocket(): FakeSocket {
  const sent: string[] = [];
  const closes: { readonly code: number; readonly reason: string }[] = [];
  return {
    sent,
    closes,
    send: (raw) => void sent.push(raw),
    close: (code, reason) => void closes.push({ code, reason }),
    frames: () => sent.map((raw) => JSON.parse(raw)),
  };
}

type DispatchMode = 'ok' | 'full' | 'throw' | 'rate';

function createDispatchFixture() {
  const tokens = new Map<string, string>();
  const dispatched: {
    path: string;
    anonId: string | null;
    auth: string | null;
  }[] = [];
  const telemetry: { signal: string; payload: unknown }[] = [];
  let mode: DispatchMode = 'ok';
  const handler = createAppMuxHandler({
    tokenFor: (connId) => tokens.get(connId),
    setToken: (connId, token) => void tokens.set(connId, token),
    deleteToken: (connId) => void tokens.delete(connId),
    dispatch: async (request) => {
      const url = new URL(request.url);
      dispatched.push({
        path: url.pathname,
        anonId: request.headers.get(ANON_ID_HEADER),
        auth: request.headers.get('Authorization'),
      });
      if (mode === 'throw') throw new Error('secret-db-password');
      if (mode === 'rate') return new Response(null, { status: 429 });
      const body = url.pathname.endsWith('/heartbeat')
        ? { watched: false, ...(mode === 'full' ? { full: true } : {}) }
        : { responses: [{ ok: true }] };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    verifySession: async (_identity, token) =>
      token === 'fresh-ok'
        ? { kind: 'ok' }
        : { kind: 'revoked', reason: 'session_revoked', epoch: 4 },
    ingestTelemetry: async (signal, payload) => {
      telemetry.push({ signal, payload });
      return 200;
    },
  });
  return {
    handler,
    tokens,
    dispatched,
    telemetry,
    setMode: (next: DispatchMode) => {
      mode = next;
    },
  };
}
async function createMuxFixture() {
  const fixture = createDispatchFixture();
  const { handler, tokens } = fixture;
  const time = createHarnessClock({ startMs: 1_000 });
  const sockets = new Map<string, FakeSocket>();
  const hub = new PubSubHub({
    store: createMemoryHubStore(),
    socket: (id) => sockets.get(id) ?? null,
    logger: createNoopLogger(),
    now: time.clock.now,
    mux: handler,
    onMuxForget: (id) => void tokens.delete(id),
  });
  const ws = fakeSocket();
  sockets.set('c1', ws);
  await hub.open('c1', ['user:acct-alice'], { mux: true, identity: ALICE });
  return {
    hub,
    ws,
    ...fixture,
  };
}

test('createAppMuxHandler enforces server identity, and token memory', async () => {
  const f = await createMuxFixture();
  await f.hub.message(
    'c1',
    encodeFrame({ op: 'sync.q', id: 'no-tok', batch: { queries: [] } })
  );
  expect(f.ws.frames().at(-1)).toEqual({
    op: 'sync.http',
    id: 'no-tok',
    rebind: true,
    reason: 'busy',
  });
  expect(
    extractMuxBearerToken(
      new Request('https://api.example.test/api/pubsub?token=tok-1')
    )
  ).toBe('tok-1');
  f.tokens.set('c1', 'tok-1');

  await f.hub.message(
    'c1',
    JSON.stringify({
      op: 'sync.q',
      id: 'forged',
      batch: { queries: [] },
      accountId: 'victim',
    })
  );
  expect(f.dispatched).toEqual([]);
  await f.hub.message(
    'c1',
    encodeFrame({ op: 'sync.q', id: 'q1', batch: { queries: [] } })
  );
  expect(f.dispatched.at(-1)).toEqual({
    path: '/api/query',
    anonId: ALICE_DEVICE,
    auth: 'Bearer tok-1',
  });
});
test('oversized mutations fall back to HTTP without closing the socket', async () => {
  const f = await createMuxFixture();
  f.tokens.set('c1', 'tok-1');
  await f.hub.message(
    'c1',
    encodeFrame({
      op: 'sync.m',
      id: 'm-big',
      batch: { pad: '漢'.repeat(12_000) },
    })
  );
  expect(f.ws.frames().at(-1)).toEqual({
    op: 'sync.http',
    id: 'm-big',
    reason: 'too_large',
  });
  expect(f.ws.closes).toEqual([]);
  expect(
    await f.handler.syncMutate(
      ALICE,
      {
        op: 'sync.m',
        id: 'direct-big',
        batch: { pad: 'a'.repeat(MAX_MUX_SYNC_BYTES) },
      },
      'c1'
    )
  ).toEqual({ kind: 'http', reason: 'too_large' });
});

test('createAppMuxHandler redacts errors and handles rate limits', async () => {
  const f = await createMuxFixture();
  f.tokens.set('c1', 'tok-1');
  f.setMode('throw');
  await f.hub.message(
    'c1',
    encodeFrame({ op: 'sync.q', id: 'q-err', batch: { queries: [] } })
  );
  expect(f.ws.frames().at(-1)).toEqual({
    op: 'sync.http',
    id: 'q-err',
    reason: 'busy',
  });
  expect(f.ws.sent.at(-1)).not.toContain('secret');

  f.setMode('rate');
  await f.hub.message(
    'c1',
    encodeFrame({ op: 'sync.q', id: 'q-429', batch: { queries: [] } })
  );
  expect(f.ws.frames().at(-1)).toEqual({
    op: 'sync.http',
    id: 'q-429',
    reason: 'busy',
  });
});
test('telemetry and full heartbeats precede revoked rebind', async () => {
  const f = await createMuxFixture();
  f.tokens.set('c1', 'tok-1');
  f.setMode('full');
  await f.hub.message(
    'c1',
    encodeFrame({
      op: 'obs.beat',
      place: 'spaces',
      activity: 'browsing',
      game: null,
      ts: 1_000,
    })
  );
  expect(f.ws.frames().at(-1)).toEqual({ op: 'obs.full' });
  await f.hub.message(
    'c1',
    encodeFrame({
      op: 'obs.tel',
      sample: { signal: 'metrics', body: { resourceMetrics: [] } },
    })
  );
  await f.hub.message(
    'c1',
    encodeFrame({ op: 'obs.tel', sample: { signal: 'bogus', body: {} } })
  );
  expect(f.telemetry).toEqual([
    { signal: 'metrics', payload: { resourceMetrics: [] } },
  ]);

  await f.hub.message(
    'c1',
    encodeFrame({ op: 'auth.rebind', token: 'fresh-ok' })
  );
  expect(f.tokens.get('c1')).toBe('fresh-ok');
  await f.hub.message(
    'c1',
    encodeFrame({ op: 'auth.rebind', token: 'revoked' })
  );
  expect(f.ws.frames().at(-1)).toEqual({
    op: 'auth.revoked',
    reason: 'session_revoked',
    epoch: 4,
  });
  expect(f.ws.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
  expect(f.tokens.has('c1')).toBe(false);
});

type SessionRead = {
  readonly scope: RequestReadScope | undefined;
  readonly skippedSubscriptions: boolean;
};

const ALICE_SESSION = {
  externalUserId: 'ext-alice',
  accountId: 'acct-alice',
  email: null,
  expiresAt: new Date(60_000),
  authenticatedAt: new Date(1_000),
  linkedAccount: { accountId: 'acct-alice', deleted: false },
};

async function createTestAuthServer(
  db: SqlClientImplBunSqlite,
  reads: SessionRead[] = []
) {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  await seedAccounts(db);
  return createServer(
    {
      clock: time.clock,
      timers: time.timers,
      createId: time.createId,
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
        create: async ({ getSql }) => ({
          signInMethods: [],
          revokeProviderToken: async () => 'unavailable',
          server: {
            provider: 'test',
            verifySessionToken: async (token, tx) => {
              const client = tx ?? getSql();
              reads.push({
                scope: getRequestReadScope(client),
                skippedSubscriptions: skipsLinkedSubscriptionPrefetch(client),
              });
              return token === 'valid-alice' ? ALICE_SESSION : null;
            },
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
    { app: composeSubs([]), servers: composeSubServers([]) }
  );
}

test('each live session refresh outside a request gets a fresh SQL scope without a subscription read', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    const reads: SessionRead[] = [];
    const server = await createTestAuthServer(db, reads);
    expect(apiRequestAsyncLocalStorage.getStore()).toBeUndefined();
    expect(await verifyServerSession(server, ALICE, 'valid-alice')).toEqual({
      kind: 'ok',
    });
    expect(await verifyServerSession(server, ALICE, 'valid-alice')).toEqual({
      kind: 'ok',
    });
    expect(reads.map((read) => read.skippedSubscriptions)).toEqual([
      true,
      true,
    ]);
    expect(reads[0]?.scope).toBeDefined();
    expect(reads[1]?.scope).toBeDefined();
    expect(reads[0]?.scope).not.toBe(reads[1]?.scope);
    expect(apiRequestAsyncLocalStorage.getStore()).toBeUndefined();
  } finally {
    await db.disconnect();
  }
});

test('verifyServerSession fails closed on revoked, deleted, anon-upgrade, and mismatched identities', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    const server = await createTestAuthServer(db);
    expect(
      await verifyServerSession(
        server,
        { ...ALICE, actorId: 'acct-bob' },
        'valid-alice'
      )
    ).toEqual({ kind: 'revoked', reason: 'session_revoked', epoch: 0 });
    expect(
      await verifyServerSession(
        server,
        { ...ALICE, accountId: 'acct-bob' },
        'valid-alice'
      )
    ).toEqual({ kind: 'revoked', reason: 'session_revoked', epoch: 0 });
    expect(
      await verifyServerSession(
        server,
        { ...ALICE, accountId: null },
        'valid-alice'
      )
    ).toEqual({ kind: 'revoked', reason: 'session_revoked', epoch: 0 });
    expect(await verifyServerSession(server, ALICE, 'revoked-token')).toEqual({
      kind: 'revoked',
      reason: 'session_revoked',
      epoch: 0,
    });
    expect(
      await verifyServerSession(
        server,
        {
          actorId: 'acct-deleted',
          accountId: 'acct-deleted',
          deviceId: DELETED_DEVICE,
        },
        'revoked-token'
      )
    ).toEqual({ kind: 'revoked', reason: 'account_withdrawn', epoch: 0 });
  } finally {
    await db.disconnect();
  }
});

async function seedAccounts(db: SqlClientImplBunSqlite) {
  await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
  await db.run(sql`
    INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
    VALUES (${'acct-alice'}, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 0, NULL),
           (${'acct-deleted'}, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 0, '1970-01-01T00:00:01.000Z')`);
  await db.run(sql`
    INSERT INTO auth_account_devices (id, created_at, updated_at, user_id, device_id)
    VALUES ('link-1', '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 'acct-deleted', ${DELETED_DEVICE})`);
}
