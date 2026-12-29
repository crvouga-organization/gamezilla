import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import {
  attachPipelinedCommit,
  type SqlClient,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AuthApiRoutes } from '@product/auth-server/auth-routes';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { ANON_ID_HEADER } from '@product/auth-shared/session-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { Hono } from 'hono';

const DEVICE = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';

function databaseWaits() {
  let inFlight = 0;
  let waits = 0;
  return {
    taken: () => waits,
    reset: () => {
      waits = 0;
    },
    async answer<T>(run: () => Promise<T>): Promise<T> {
      if (inFlight === 0) waits += 1;
      inFlight += 1;
      await new Promise((resolve) => setImmediate(resolve));
      try {
        return await run();
      } finally {
        inFlight -= 1;
      }
    },
  };
}

type Waits = ReturnType<typeof databaseWaits>;

function answeringStatements(db: SqlClient, waits: Waits): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (query) => waits.answer(() => db.query(query)),
    run: (query) => waits.answer(() => db.run(query)),
    prepare: (query) => db.prepare(query),
    transaction: (run, mode) => db.transaction(run, mode),
  };
}

function waiting(db: SqlClient, waits: Waits): SqlClient {
  return {
    ...answeringStatements(db, waits),
    transaction: (run, mode) =>
      db.transaction(async (tx) => {
        let commit: Promise<void> | undefined;
        const sendCommit = () => {
          commit ??= waits.answer(async () => {});
          return commit;
        };
        const result = await run(
          attachPipelinedCommit(
            answeringStatements(tx, waits),
            () => void sendCommit()
          )
        );
        await sendCommit();
        return result;
      }, mode),
  };
}

function signedIn(waits: Waits, verified: string[]): AuthServerPort {
  return {
    provider: 'idp',
    verifySessionToken: (token) =>
      waits.answer(async () => {
        verified.push(token);
        return {
          externalUserId: 'external-person',
          accountId: null,
          email: 'person@example.test',
          expiresAt: null,
          authenticatedAt: null,
          synthetic: false,
        };
      }),
    getUser: () =>
      waits.answer(async () => ({
        externalUserId: 'external-person',
        email: 'person@example.test',
        displayName: null,
        avatarUrl: null,
        identities: [
          {
            provider: 'google' as const,
            providerUserId: 'google-person',
            email: 'person@example.test',
            emailVerified: true,
            isPrivateEmail: false,
            emailForwarding: true,
            name: null,
            linkedAt: '2026-01-01T00:00:00.000Z',
            lastSignInAt: null,
          },
        ],
      })),
    deleteUser: async () => {},
  };
}

// regression: identity-refresh-waited-on-each-lookup-in-turn
test('refreshing a signed-in identity runs independent database work together', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${ACCOUNT})`);
    await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'idp:external-person'}, ${ACCOUNT}, ${'idp'}, ${'external-person'})`);
    const waits = databaseWaits();
    const verified: string[] = [];
    const ports = createHarnessAdapters({ seed: 1 });
    const app = new Hono<ApiHonoEnv>()
      .use('*', async (c, next) => {
        c.set('sqlClient', waiting(db, waits));
        c.set('authServer', signedIn(waits, verified));
        await next();
      })
      .route('/api', new AuthApiRoutes(ports.clock, ports.createId).build());
    const refresh = async () =>
      (
        await app.request('http://api.test/api/identity/refresh', {
          method: 'POST',
          headers: {
            [ANON_ID_HEADER]: DEVICE,
            Authorization: 'Bearer session-token',
          },
          body: '{}',
        })
      ).status;
    expect(await refresh()).toBe(200);
    waits.reset();
    verified.length = 0;

    expect(await refresh()).toBe(200);

    expect(verified).toEqual(['session-token']);
    expect(waits.taken()).toBeLessThanOrEqual(6);
  } finally {
    await db.disconnect();
  }
});

async function identityRoutes(
  run: (args: {
    readonly db: SqlClient;
    readonly post: (
      path: string
    ) => Promise<{ readonly status: number; readonly waited: number }>;
  }) => Promise<void>
) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const waits = databaseWaits();
    const ports = createHarnessAdapters({ seed: 1 });
    const app = new Hono<ApiHonoEnv>()
      .use('*', async (c, next) => {
        c.set('sqlClient', waiting(db, waits));
        c.set('authServer', signedIn(waits, []));
        await next();
      })
      .route(
        '/api',
        new AuthApiRoutes(ports.clock, ports.createId, () => {}).build()
      );
    const post = async (path: string) => {
      waits.reset();
      const response = await app.request(`http://api.test${path}`, {
        method: 'POST',
        headers: {
          [ANON_ID_HEADER]: DEVICE,
          Authorization: 'Bearer session-token',
        },
        body: JSON.stringify({ userId: ACCOUNT }),
      });
      return { status: response.status, waited: waits.taken() };
    };
    await run({ db, post });
  } finally {
    await db.disconnect();
  }
}

// regression: identity-routes-waited-on-push-rows-and-guest-writes
test('a guest is minted and then recognised without waiting on each statement', async () => {
  await identityRoutes(async ({ post }) => {
    const minted = await post('/api/identity/anon/ensure');
    const returning = await post('/api/identity/anon/ensure');

    expect([minted.status, returning.status]).toEqual([200, 200]);
    expect(minted.waited).toBeLessThanOrEqual(3);
    expect(returning.waited).toBeLessThanOrEqual(2);
  });
});

// regression: identity-routes-waited-on-push-rows-and-guest-writes
test('a refresh is answered before the rows it pushes are read', async () => {
  await identityRoutes(async ({ db, post }) => {
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${ACCOUNT})`);
    await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'idp:external-person'}, ${ACCOUNT}, ${'idp'}, ${'external-person'})`);
    await post('/api/identity/refresh');

    const again = await post('/api/identity/refresh');

    expect(again.status).toBe(200);
    expect(again.waited).toBeLessThanOrEqual(4);
  });
});
