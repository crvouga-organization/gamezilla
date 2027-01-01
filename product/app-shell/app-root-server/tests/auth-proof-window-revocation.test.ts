import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { VerifiedSession } from '@platform/sign-in-shared/verified-session';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { createAuthRouteRevocationHandler } from '@product/app-root-server/auth-api-routes';
import { createSaveAuthHintCache } from '@product/app-root-server/resolve-save-auth';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import { clearBearerAccountCache } from '@product/auth-shared/bearer-resolve';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import type { AuthContext } from '@product/auth-shared/types';
import { Hono } from 'hono';

const DEVICE_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const START_MS = Date.UTC(2026, 0, 1);

type StoredSession = {
  readonly externalUserId: string;
  readonly expiresAtMs: number;
};

afterEach(() => {
  clearBearerAccountCache();
});

function readBearer(header: string | null): string | null {
  if (header === null) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim() ?? '';
  return token.length > 0 ? token : null;
}

function buildProofWindowApp(args: {
  readonly db: SqlClient;
  readonly clock: ReturnType<typeof createHarnessClock>['clock'];
  readonly sessions: Map<string, StoredSession>;
  readonly authServer: AuthServerPort;
  readonly authHintCache: ReturnType<typeof createSaveAuthHintCache>;
}) {
  const { db, clock, sessions, authServer, authHintCache } = args;
  const authApp = new Hono().route(
    '/api',
    new Hono()
      .get('/auth/session', (c) => {
        const token = readBearer(c.req.header('authorization') ?? null);
        const found = token === null ? undefined : sessions.get(token);
        return found === undefined || found.expiresAtMs <= clock.now()
          ? c.json({ error: 'unauthorized' }, 401)
          : c.json({ user: { id: found.externalUserId } }, 200);
      })
      .post('/auth/sign-out', (c) => {
        const token = readBearer(c.req.header('authorization') ?? null);
        if (token !== null) sessions.delete(token);
        return c.json({ ok: true }, 200);
      })
  );
  return new Hono().route(
    '/api',
    new Hono<ApiHonoEnv<AuthContext>>()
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
            fetch: (req) => Promise.resolve(authApp.fetch(req)),
          },
          pathPrefix: '/auth',
          env: { clock, events: null },
          authHintCache,
        })
      )
  );
}

function makeCountedDb(db: SqlClient) {
  let externalLookups = 0;
  const countedDb: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (statement) => db.prepare(statement),
    run: (statement) => db.run(statement),
    transaction: (fn, mode) => db.transaction(fn, mode),
    query: (statement) => {
      if (statement.sql.includes('auth_external_accounts')) {
        externalLookups += 1;
      }
      return db.query(statement);
    },
  };
  return { countedDb, lookups: () => externalLookups };
}

function makeSessionAuthServer(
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
        email: 'idp-a@example.test',
        expiresAt: new Date(found.expiresAtMs),
        authenticatedAt: new Date(START_MS),
      };
    },
    getUser: async () => null,
    deleteUser: async () => {},
  };
}

async function openProofWindowFixture() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, registerTables([...AUTH_TABLES]));
  await db.run(sql`INSERT INTO auth_users (id) VALUES (${ACCOUNT_A})`);
  await db.run(
    sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
        VALUES (${'idp:idp-a'}, ${ACCOUNT_A}, ${'idp'}, ${'idp-a'})`
  );
  const { clock } = createHarnessClock({ startMs: START_MS });
  const { createId } = createHarnessIds(42);
  const authHintCache = createSaveAuthHintCache(clock.now);
  const sessions = new Map<string, StoredSession>();
  const authServer = makeSessionAuthServer(sessions, clock.now);
  const hosted = buildProofWindowApp({
    db,
    clock,
    sessions,
    authServer,
    authHintCache,
  });
  const counted = makeCountedDb(db);
  const sessionAuth = new SessionAuth(authServer, { clock, createId });
  return {
    db,
    clock,
    sessions,
    authHintCache,
    hosted,
    sessionAuth,
    ...counted,
  };
}

function authRequest(path: string, token: string): Request {
  return new Request(`https://api.example.test${path}`, {
    method: 'POST',
    headers: { [ANON_ID_HEADER]: DEVICE_A, Authorization: `Bearer ${token}` },
  });
}

test('repeat authenticated opens inside cache window skip redundant auth DB lookups and sign-out refuses immediately', async () => {
  const f = await openProofWindowFixture();
  try {
    const token = 'tok-cached-open';
    f.sessions.set(token, {
      externalUserId: 'idp-a',
      expiresAtMs: START_MS + 15 * 60_000,
    });
    const open = () =>
      f.sessionAuth.resolveAuthContext(
        f.countedDb,
        authRequest('/api/query', token)
      );
    expect(await open()).toMatchObject({ 'auth/account-id': ACCOUNT_A });
    f.clock.advance(30_000);
    expect(await open()).toMatchObject({ 'auth/account-id': ACCOUNT_A });
    expect(f.lookups()).toBe(1);

    const hintReq = authRequest('/api/query', token);
    f.authHintCache.remember(hintReq, {
      accountId: ACCOUNT_A,
      actorId: ACCOUNT_A,
      deviceId: DEVICE_A,
      isAnon: false,
    });
    const signOutRes = await f.hosted.request(
      'https://api.example.test/api/auth/sign-out',
      { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
    );
    expect(signOutRes.status).toBe(200);
    expect(f.authHintCache.read(hintReq)).toBeUndefined();
    const sessionRes = await f.hosted.request(
      'https://api.example.test/api/auth/session',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } }
    );
    expect(sessionRes.status).toBe(401);
    expect(await open()).toEqual({});
  } finally {
    await f.db.disconnect();
  }
});

test('deleted accounts are immediately refused inside the warm proof and cache window', async () => {
  const f = await openProofWindowFixture();
  try {
    const token = 'tok-deleted-in-window';
    f.sessions.set(token, {
      externalUserId: 'idp-a',
      expiresAtMs: START_MS + 15 * 60_000,
    });
    expect(
      await f.sessionAuth.resolveAuthContext(
        f.countedDb,
        authRequest('/api/query', token)
      )
    ).toMatchObject({ 'auth/account-id': ACCOUNT_A });
    await f.db.run(
      sql`INSERT INTO auth_account_devices (id, user_id, device_id) VALUES (${'link-a'}, ${ACCOUNT_A}, ${DEVICE_A})`
    );
    await f.db.run(
      sql`UPDATE auth_users SET deleted_at = ${new Date(f.clock.now()).toISOString()} WHERE id = ${ACCOUNT_A}`
    );
    expect(
      await f.sessionAuth.resolveAuthContext(
        f.countedDb,
        authRequest('/api/mutations', token)
      )
    ).toEqual({ accountDeleted: true });
    expect(
      await f.sessionAuth.resolveAuthContext(
        f.countedDb,
        authRequest('/api/query', token)
      )
    ).toEqual({});
  } finally {
    await f.db.disconnect();
  }
});
