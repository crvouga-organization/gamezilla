import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { VerifiedSession } from '@platform/sign-in-shared/verified-session';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type { SyncAppAuth } from '@platform/sync-engine-server/sync-app-auth';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { createAuthRouteRevocationHandler } from '@product/app-root-server/auth-api-routes';
import { createSaveAuthHintCache } from '@product/app-root-server/resolve-save-auth';
import { bearerAccountCache } from '@product/auth-shared/account-privacy';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import {
  BearerAuthResolver,
  clearBearerAccountCache,
} from '@product/auth-shared/bearer-resolve';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import {
  AUTH_REVOCATION_EVENT_TYPE,
  AUTH_REVOCATION_TOPIC,
} from '@product/auth-shared/topic-map';
import type { AuthContext } from '@product/auth-shared/types';
import { Hono } from 'hono';

const DEVICE_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_B = '22222222-2222-4222-8222-222222222222';
const ACCOUNT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACCOUNT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const START_MS = Date.UTC(2026, 0, 1);

type StoredSession = {
  readonly externalUserId: string;
  readonly email: string | null;
  readonly expiresAtMs: number;
};

afterEach(() => {
  clearBearerAccountCache();
});

function authEntry(accountId: string | null, actorId: string): SyncAppAuth {
  return {
    accountId,
    actorId,
    deviceId: DEVICE_A,
    isAnon: accountId === null,
  };
}

function bearerRequest(deviceId: string, token: string): Request {
  return new Request('https://api.example.test/api/query', {
    method: 'POST',
    headers: {
      [ANON_ID_HEADER]: deviceId,
      Authorization: `Bearer ${token}`,
    },
  });
}

function anonRequest(deviceId: string): Request {
  return new Request('https://api.example.test/api/query', {
    method: 'POST',
    headers: { [ANON_ID_HEADER]: deviceId },
  });
}

function readBearerHeader(header: string | null): string | null {
  if (header === null) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (match === null) return null;
  const token = match[1]?.trim() ?? '';
  return token.length > 0 ? token : null;
}

function recordingPubSub() {
  const published: Array<{ readonly topic: string; readonly data: unknown }> =
    [];
  const pubsub: PubSub = {
    publish: async (topic, data) => {
      published.push({ topic, data });
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  return { pubsub, published };
}

function buildAuthHandlerApp(
  sessions: Map<string, StoredSession>,
  now: () => number
) {
  return new Hono().route(
    '/api',
    new Hono()
      .get('/auth/session', (c) => {
        const token = readBearerHeader(c.req.header('authorization') ?? null);
        const found = token === null ? undefined : sessions.get(token);
        if (found === undefined || found.expiresAtMs <= now()) {
          return c.json({ error: 'unauthorized' }, 401);
        }
        return c.json({ user: { id: found.externalUserId } }, 200);
      })
      .post('/auth/sign-out', (c) => {
        const token = readBearerHeader(c.req.header('authorization') ?? null);
        if (token !== null) sessions.delete(token);
        return c.json({ ok: true }, 200);
      })
      .post('/auth/sign-out-all', (c) => {
        const token = readBearerHeader(c.req.header('authorization') ?? null);
        const found = token === null ? undefined : sessions.get(token);
        if (found === undefined || found.expiresAtMs <= now()) {
          return c.json({ error: 'unauthorized' }, 401);
        }
        for (const [key, value] of sessions) {
          if (value.externalUserId === found.externalUserId) {
            sessions.delete(key);
          }
        }
        return c.json({ ok: true }, 200);
      })
  );
}

function sessionAuthServer(
  sessions: Map<string, StoredSession>,
  now: () => number
): AuthServerPort {
  return {
    provider: 'idp',
    verifySessionToken: async (token): Promise<VerifiedSession | null> => {
      const found = sessions.get(token);
      if (found === undefined || found.expiresAtMs <= now()) return null;
      return {
        externalUserId: found.externalUserId,
        accountId: null,
        email: found.email,
        expiresAt: new Date(found.expiresAtMs),
        authenticatedAt: new Date(START_MS),
      };
    },
    getUser: async () => null,
    deleteUser: async () => {},
  };
}

async function openSignOutServer(authServerOverride?: AuthServerPort) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, registerTables([...AUTH_TABLES]));
  const { clock } = createHarnessClock({ startMs: START_MS });
  const { createId } = createHarnessIds(99);
  const { pubsub, published } = recordingPubSub();
  const authHintCache = createSaveAuthHintCache(clock.now);
  const sessions = new Map<string, StoredSession>();
  const authServer =
    authServerOverride ?? sessionAuthServer(sessions, clock.now);
  const authApp = buildAuthHandlerApp(sessions, clock.now);
  const app = new Hono<ApiHonoEnv<AuthContext>>()
    .use('*', async (c, next) => {
      c.set('sqlClient', db);
      c.set('authServer', authServer);
      await next();
    })
    .all(
      '/auth/*',
      createAuthRouteRevocationHandler({
        handler: {
          pathPrefix: '/auth',
          fetch: (request) => Promise.resolve(authApp.fetch(request)),
        },
        pathPrefix: '/auth',
        env: { clock, events: pubsub },
        authHintCache,
      })
    );
  const hosted = new Hono().route('/api', app);

  const seedSignedInUser = async (idpId: string, accountId: string) => {
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${accountId})`);
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
          VALUES (${`idp:${idpId}`}, ${accountId}, ${'idp'}, ${idpId})`
    );
  };

  const sessionStatus = async (token: string): Promise<number> =>
    (
      await hosted.request('https://api.example.test/api/auth/session', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      })
    ).status;

  return {
    db,
    clock,
    createId,
    sessions,
    authServer,
    authHintCache,
    published,
    hosted,
    seedSignedInUser,
    sessionStatus,
  };
}

test('SaveAuthHintCache evicts matching account, actorId, and bearer entries without disturbing others', () => {
  const { clock } = createHarnessClock({ startMs: START_MS });
  const cache = createSaveAuthHintCache(clock.now);
  const reqA1 = bearerRequest(DEVICE_A, 'tok-a1');
  const reqA2 = bearerRequest(DEVICE_B, 'tok-a1');
  const reqB = bearerRequest(DEVICE_A, 'tok-b');
  const reqAnon = anonRequest(DEVICE_A);

  cache.remember(reqA1, authEntry(ACCOUNT_A, ACCOUNT_A));
  cache.remember(reqA2, authEntry(ACCOUNT_A, ACCOUNT_A));
  cache.remember(reqB, authEntry(ACCOUNT_B, ACCOUNT_B));
  cache.remember(reqAnon, authEntry(null, ACCOUNT_A));

  cache.invalidateBearer('');
  cache.invalidateBearer('   ');
  cache.invalidateAccount('');
  expect(cache.read(reqA1)).toBeDefined();

  cache.invalidateBearer('  tok-a1  ');
  expect(cache.read(reqA1)).toBeUndefined();
  expect(cache.read(reqA2)).toBeUndefined();
  expect(cache.read(reqB)).toBeDefined();
  expect(cache.read(reqAnon)).toBeDefined();

  cache.remember(reqA1, authEntry(ACCOUNT_A, ACCOUNT_A));
  cache.invalidateAccount(ACCOUNT_A);
  expect(cache.read(reqA1)).toBeUndefined();
  expect(cache.read(reqAnon)).toBeUndefined();
  expect(cache.read(reqB)).toBeDefined();
});

async function warmSignOutCaches(
  s: Awaited<ReturnType<typeof openSignOutServer>>,
  token: string,
  deviceId: string
) {
  const resolver = new BearerAuthResolver(s.db, s.authServer, {
    clock: s.clock,
    createId: s.createId,
  });
  expect(await resolver.buildAppAuthContext(token, deviceId)).toMatchObject({
    'auth/account-id': ACCOUNT_A,
  });
  const binding = bearerAccountCache.bindingFor(
    s.db,
    'idp',
    'idp-a',
    'idp-a@example.test'
  );
  expect(
    bearerAccountCache.read(binding.cache, binding.key, s.clock.now)
  ).not.toBeNull();
  return { resolver, binding };
}

function expectSignedOutEvent(
  published: readonly { readonly topic: string; readonly data: unknown }[],
  accountId: string
) {
  expect(published).toEqual([
    {
      topic: AUTH_REVOCATION_TOPIC(accountId),
      data: {
        type: AUTH_REVOCATION_EVENT_TYPE,
        accountId,
        reason: 'signed_out',
        issuedAtMs: START_MS,
      },
    },
  ]);
}

async function expectIdenticalSignOutResponses(
  hosted: Hono,
  headersList: readonly (Record<string, string> | undefined)[]
) {
  const responses = await Promise.all(
    headersList.map((headers) =>
      hosted.request('https://api.example.test/api/auth/sign-out', {
        method: 'POST',
        ...(headers === undefined ? {} : { headers }),
      })
    )
  );
  for (const res of responses) {
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  }
}

test('POST /api/auth/sign-out evicts caches, publishes revocation, returns 401 immediately, and never leaks token existence', async () => {
  const s = await openSignOutServer();
  try {
    await s.seedSignedInUser('idp-a', ACCOUNT_A);
    const token = 'tok-live-a';
    const expiredToken = 'tok-expired-a';
    s.sessions.set(token, {
      externalUserId: 'idp-a',
      email: 'idp-a@example.test',
      expiresAtMs: START_MS + 60_000,
    });
    s.sessions.set(expiredToken, {
      externalUserId: 'idp-a',
      email: 'idp-a@example.test',
      expiresAtMs: START_MS - 1_000,
    });

    const { resolver, binding } = await warmSignOutCaches(s, token, DEVICE_A);
    const req = bearerRequest(DEVICE_A, token);
    const expiredReq = bearerRequest(DEVICE_A, expiredToken);
    s.authHintCache.remember(req, authEntry(ACCOUNT_A, ACCOUNT_A));
    s.authHintCache.remember(expiredReq, authEntry(ACCOUNT_A, ACCOUNT_A));
    expect(await s.sessionStatus(token)).toBe(200);

    const validRes = await s.hosted.request(
      'https://api.example.test/api/auth/sign-out',
      { method: 'POST', headers: { Authorization: `bearer ${token}` } }
    );
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toEqual({ ok: true });
    expect(s.authHintCache.read(req)).toBeUndefined();
    expect(
      bearerAccountCache.read(binding.cache, binding.key, s.clock.now)
    ).toBeNull();
    expect(await s.sessionStatus(token)).toBe(401);
    expect(await resolver.buildAppAuthContext(token, DEVICE_A)).toBeNull();
    expectSignedOutEvent(s.published, ACCOUNT_A);

    await expectIdenticalSignOutResponses(s.hosted, [
      { Authorization: `Bearer ${expiredToken}` },
      { Authorization: 'Bearer missing-token' },
      { Authorization: 'Bearer    ' },
      { Authorization: 'Basic not-a-bearer' },
      undefined,
    ]);
    expect(s.authHintCache.read(expiredReq)).toBeUndefined();
    expect(s.published).toHaveLength(1);
  } finally {
    await s.db.disconnect();
  }
});

test('POST /api/auth/sign-out-all evicts every device hint, bearer cache, publishes revocation, and returns 401 on all tokens', async () => {
  const s = await openSignOutServer();
  try {
    await s.seedSignedInUser('idp-a', ACCOUNT_A);
    const tok1 = 'tok-device-1';
    const tok2 = 'tok-device-2';
    s.sessions.set(tok1, {
      externalUserId: 'idp-a',
      email: 'idp-a@example.test',
      expiresAtMs: START_MS + 60_000,
    });
    s.sessions.set(tok2, {
      externalUserId: 'idp-a',
      email: 'idp-a@example.test',
      expiresAtMs: START_MS + 60_000,
    });

    const { resolver, binding } = await warmSignOutCaches(s, tok1, DEVICE_A);
    const req1 = bearerRequest(DEVICE_A, tok1);
    const req2 = bearerRequest(DEVICE_B, tok2);
    s.authHintCache.remember(req1, authEntry(ACCOUNT_A, ACCOUNT_A));
    s.authHintCache.remember(req2, authEntry(ACCOUNT_A, ACCOUNT_A));

    const unauthorized = await s.hosted.request(
      'https://api.example.test/api/auth/sign-out-all',
      { method: 'POST' }
    );
    expect(unauthorized.status).toBe(401);
    expect(s.authHintCache.read(req1)).toBeDefined();
    expect(s.published).toEqual([]);

    const res = await s.hosted.request(
      'https://api.example.test/api/auth/sign-out-all',
      { method: 'POST', headers: { Authorization: `Bearer ${tok1}` } }
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(s.authHintCache.read(req1)).toBeUndefined();
    expect(s.authHintCache.read(req2)).toBeUndefined();
    expect(
      bearerAccountCache.read(binding.cache, binding.key, s.clock.now)
    ).toBeNull();
    expect(await s.sessionStatus(tok1)).toBe(401);
    expect(await s.sessionStatus(tok2)).toBe(401);
    expect(await resolver.buildAppAuthContext(tok2, DEVICE_B)).toBeNull();
    expectSignedOutEvent(s.published, ACCOUNT_A);
  } finally {
    await s.db.disconnect();
  }
});

test('sign-out revocation honors linkedAccount on verified sessions and skips deleted linked accounts', async () => {
  const linkedAccountServer: AuthServerPort = {
    provider: 'idp',
    verifySessionToken: async (token, _db?: SqlClient) =>
      token === 'live-linked'
        ? {
            externalUserId: 'idp-linked',
            accountId: null,
            email: null,
            expiresAt: null,
            authenticatedAt: null,
            linkedAccount: { accountId: ACCOUNT_B, deleted: false },
          }
        : {
            externalUserId: 'idp-deleted',
            accountId: null,
            email: null,
            expiresAt: null,
            authenticatedAt: null,
            linkedAccount: { accountId: ACCOUNT_B, deleted: true },
          },
    getUser: async () => null,
    deleteUser: async () => {},
  };
  const s = await openSignOutServer(linkedAccountServer);
  try {
    const liveRes = await s.hosted.request(
      'https://api.example.test/api/auth/sign-out',
      { method: 'POST', headers: { Authorization: 'Bearer live-linked' } }
    );
    const deletedRes = await s.hosted.request(
      'https://api.example.test/api/auth/sign-out',
      { method: 'POST', headers: { Authorization: 'Bearer deleted-linked' } }
    );
    expect(liveRes.status).toBe(200);
    expect(deletedRes.status).toBe(200);
    expect(s.published).toEqual([
      {
        topic: AUTH_REVOCATION_TOPIC(ACCOUNT_B),
        data: {
          type: AUTH_REVOCATION_EVENT_TYPE,
          accountId: ACCOUNT_B,
          reason: 'signed_out',
          issuedAtMs: START_MS,
        },
      },
    ]);
  } finally {
    await s.db.disconnect();
  }
});
