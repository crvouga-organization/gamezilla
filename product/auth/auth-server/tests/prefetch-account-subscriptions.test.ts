import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { VerifiedSession } from '@platform/sign-in-shared/verified-session';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import {
  AuthApiRoutes,
  type ResolvedIdentityAuth,
} from '@product/auth-server/auth-routes';
import { prefetchSignedInAccountSubscriptions } from '@product/auth-server/prefetch-account-subscriptions';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { ANON_ID_HEADER } from '@product/auth-shared/session-middleware';
import {
  SYNTHETIC_DEVICE_PATH,
  SYNTHETIC_MONITOR_TOKEN_HEADER,
} from '@product/auth-shared/synthetic-device';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { Hono } from 'hono';

const DEVICE = '11111111-1111-4111-8111-111111111111';
const SYNTHETIC_DEVICE = '33333333-3333-4333-8333-333333333333';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';

test('prefetchSignedInAccountSubscriptions skips guests and prefetches signed-in accounts safely', async () => {
  const queries: string[] = [];
  const db = {
    query: async <T extends Record<string, unknown>>(q: {
      sql: string;
    }): Promise<T[]> => {
      queries.push(q.sql);
      return [];
    },
  };

  expect(
    prefetchSignedInAccountSubscriptions(db, {
      isAnon: true,
      accountId: ACCOUNT,
    })
  ).toBeUndefined();
  expect(
    prefetchSignedInAccountSubscriptions(db, { isAnon: false, accountId: null })
  ).toBeUndefined();
  expect(queries).toEqual([]);

  const prefetched = prefetchSignedInAccountSubscriptions(db, {
    isAnon: false,
    accountId: ACCOUNT,
  });
  expect(prefetched?.id).toBe(ACCOUNT);
  expect(await prefetched?.read).toEqual([]);
  expect(queries).toHaveLength(1);
  expect(queries[0]).toContain('FROM billing_subscriptions');

  const failing = prefetchSignedInAccountSubscriptions(
    {
      query: () => Promise.reject(new Error('db failed')),
    },
    { isAnon: false, accountId: ACCOUNT }
  );
  expect(failing).toBeDefined();
  await expect(failing?.read).rejects.toThrow('db failed');
});

function buildAuthApp(
  db: SqlClientImplBunSqlite,
  sessionRef: { current: VerifiedSession },
  hints: ResolvedIdentityAuth[]
) {
  const ports = createHarnessAdapters({ seed: 1 });
  const authServer: AuthServerPort = {
    provider: 'idp',
    verifySessionToken: async () => sessionRef.current,
    getUser: async () => null,
    deleteUser: async () => {},
    isSyntheticMonitorCredential: async (token) => token === 'monitor-secret',
  };
  return new Hono<ApiHonoEnv>()
    .use('*', async (c, next) => {
      c.set('sqlClient', db);
      c.set('authServer', authServer);
      await next();
    })
    .route(
      '/api',
      new AuthApiRoutes(ports.clock, ports.createId, undefined, {
        onAuthResolved: (_request, auth) => {
          hints.push(auth);
        },
      }).build()
    );
}

async function openSeededAuthDb(): Promise<SqlClientImplBunSqlite> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(sql`INSERT INTO auth_users (id) VALUES (${ACCOUNT})`);
  await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
    VALUES (${'idp:ext-1'}, ${ACCOUNT}, ${'idp'}, ${'ext-1'})`);
  return db;
}

const AUTHENTICATED_AT_MS = Date.parse('2026-12-18T12:00:00.000Z');

const HUMAN_SESSION: VerifiedSession = {
  externalUserId: 'ext-1',
  accountId: ACCOUNT,
  email: 'human@example.test',
  expiresAt: null,
  authenticatedAt: new Date(AUTHENTICATED_AT_MS),
  synthetic: false,
  linkedAccount: {
    accountId: ACCOUNT,
    deleted: false,
  },
};

test('AuthApiRoutes reports resolved identity hints with synthetic classification and authenticatedAtMs across refresh and synthetic-device routes', async () => {
  const db = await openSeededAuthDb();
  try {
    const sessionRef: { current: VerifiedSession } = { current: HUMAN_SESSION };
    const hints: ResolvedIdentityAuth[] = [];
    const app = buildAuthApp(db, sessionRef, hints);
    const postRefresh = () =>
      app.request('http://api.test/api/identity/refresh', {
        method: 'POST',
        headers: { [ANON_ID_HEADER]: DEVICE, Authorization: 'Bearer tok-1' },
        body: '{}',
      });

    expect((await postRefresh()).status).toBe(200);
    sessionRef.current = { ...HUMAN_SESSION, synthetic: true };
    expect((await postRefresh()).status).toBe(200);
    expect(
      (
        await app.request('http://api.test/api/identity/anon/ensure', {
          method: 'POST',
          headers: { [ANON_ID_HEADER]: SYNTHETIC_DEVICE },
          body: '{}',
        })
      ).status
    ).toBe(200);
    expect(
      (
        await app.request(`http://api.test/api${SYNTHETIC_DEVICE_PATH}`, {
          method: 'POST',
          headers: {
            [ANON_ID_HEADER]: SYNTHETIC_DEVICE,
            [SYNTHETIC_MONITOR_TOKEN_HEADER]: 'monitor-secret',
          },
          body: '{}',
        })
      ).status
    ).toBe(200);

    expect(
      hints.map((h) => [h.isAnon, h.synthetic, h.authenticatedAtMs])
    ).toEqual([
      [false, false, AUTHENTICATED_AT_MS],
      [false, true, AUTHENTICATED_AT_MS],
      [true, undefined, undefined],
      [true, true, undefined],
    ]);
  } finally {
    await db.disconnect();
  }
});
