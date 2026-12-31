import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AuthApiRoutes } from '@product/auth-server/auth-routes';
import { AnonUserService } from '@product/auth-shared/anon-user-service';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { appAuth } from '@product/auth-shared/auth-context';
import { ensureAnonAuth } from '@product/auth-shared/ensure-anon-auth-fetch';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import {
  introduceSyntheticGuest,
  type MarkSyntheticDeviceArgs,
  markSyntheticDevice,
} from '@product/auth-shared/synthetic-device';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { Hono } from 'hono';

const TOKEN = 'synthetic-monitor-token-0123456789abcdef';
const DEVICE = '11111111-1111-4111-8111-111111111111';
const GUEST = '22222222-2222-4222-8222-222222222222';
const API = 'http://api.test';

const IDP: AuthServerPort = {
  provider: 'idp',
  verifySessionToken: async () => null,
  getUser: async () => null,
  deleteUser: async () => {},
};
const MONITORED: AuthServerPort = {
  ...IDP,
  isSyntheticMonitorCredential: async (presented) => presented === TOKEN,
};

async function withApi(
  authServer: AuthServerPort,
  run: (world: {
    readonly db: SqlClient;
    readonly ports: ReturnType<typeof createHarnessAdapters>;
    readonly mark: (token: string) => Promise<'marked' | 'unbound'>;
    readonly http: MarkSyntheticDeviceArgs['http'];
    readonly synthetic: () => Promise<boolean | undefined>;
  }) => Promise<void>
): Promise<void> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const ports = createHarnessAdapters({ seed: 1 });
    const app = new Hono<ApiHonoEnv>()
      .use('*', async (c, next) => {
        c.set('sqlClient', db);
        c.set('authServer', authServer);
        await next();
      })
      .route('/api', new AuthApiRoutes(ports.clock, ports.createId).build());
    const http = {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) =>
        app.request(String(input), init),
    };
    await run({
      db,
      ports,
      mark: (token) =>
        markSyntheticDevice({ http, apiOrigin: API, token, deviceId: DEVICE }),
      http,
      synthetic: async () =>
        appAuth(
          await new SessionAuth(authServer, ports).resolveAuthContext(
            db,
            new Request(`${API}/api/mutations`, {
              method: 'POST',
              headers: { 'x-anon-id': DEVICE },
            })
          )
        )?.synthetic,
    });
  } finally {
    await db.disconnect();
  }
}

test("monitoring's credential marks the device's anonymous account, and its writes then carry synthetic provenance", async () => {
  await withApi(MONITORED, async ({ db, ports, mark, synthetic }) => {
    expect(await mark(TOKEN)).toBe('unbound');
    await new AnonUserService(db, ports).ensureForDevice({ deviceId: DEVICE });
    expect(await synthetic()).toBeUndefined();
    expect(await mark(TOKEN)).toBe('marked');
    expect(await synthetic()).toBe(true);
    const first = await db.query(
      sql<{ synthetic_at: string }>`SELECT synthetic_at FROM auth_users`
    );
    ports.clock.advance(60_000);
    expect(await mark(TOKEN)).toBe('marked');
    expect(
      await db.query(
        sql<{ synthetic_at: string }>`SELECT synthetic_at FROM auth_users`
      )
    ).toEqual(first);
  });
});

test('monitoring introduces a guest the server has never met, and the app later finds the same account', async () => {
  await withApi(MONITORED, async ({ db, http, synthetic }) => {
    const guest = { deviceId: DEVICE, userId: GUEST };
    expect(
      await introduceSyntheticGuest({
        ...guest,
        http,
        apiOrigin: API,
        token: TOKEN,
      })
    ).toBe('marked');
    expect(await synthetic()).toBe(true);
    expect(
      await ensureAnonAuth({ ...guest, apiUrl: API, fetchFn: http.fetch })
    ).toEqual({ userId: GUEST, isAnon: true });
    expect(await synthetic()).toBe(true);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM auth_users`)
    ).toEqual([{ id: GUEST }]);
  });
});

test('a person cannot mark their own account: a wrong credential, or none configured, is refused', async () => {
  await withApi(MONITORED, async ({ db, ports, mark, synthetic }) => {
    await new AnonUserService(db, ports).ensureForDevice({ deviceId: DEVICE });
    await expect(mark('guess')).rejects.toThrow('HTTP 401');
    await expect(mark('')).rejects.toThrow('HTTP 401');
    expect(await synthetic()).toBeUndefined();
  });
  await withApi(IDP, async ({ db, ports, mark, synthetic }) => {
    await new AnonUserService(db, ports).ensureForDevice({ deviceId: DEVICE });
    await expect(mark(TOKEN)).rejects.toThrow('HTTP 404');
    expect(await synthetic()).toBeUndefined();
  });
});

test('a signed-in account is never marked through its device', async () => {
  await withApi(MONITORED, async ({ db, ports, mark }) => {
    const users = new AnonUserService(db, ports);
    const user = await users.ensureForDevice({ deviceId: DEVICE });
    await users.clearUserAnonFlag(user.userId, ports.clock.now);
    expect(await mark(TOKEN)).toBe('unbound');
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM auth_users WHERE synthetic_at IS NOT NULL`
      )
    ).toEqual([]);
  });
});
