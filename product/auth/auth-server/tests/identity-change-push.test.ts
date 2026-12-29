import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AuthApiRoutes } from '@product/auth-server/auth-routes';
import { IDENTITY_CHANGED_TABLES } from '@product/auth-server/identity-changes';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { ANON_ID_HEADER } from '@product/auth-shared/session-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { Hono } from 'hono';

const DEVICE = '11111111-1111-4111-8111-111111111111';

const SIGNED_IN: AuthServerPort = {
  provider: 'idp',
  verifySessionToken: async () => ({
    externalUserId: 'external-person',
    accountId: null,
    email: 'person@example.test',
    expiresAt: null,
    authenticatedAt: null,
    synthetic: true,
  }),
  getUser: async () => null,
  deleteUser: async () => {},
};

const SERVER_ONLY = new Set([
  'outbox_deliveries',
  'outbox_events',
  'sync_engine_topic_seq',
]);

const FILLED_ON_DEVICE = new Set(['id', 'created_at', 'updated_at']);

async function columnsANewDeviceNeeds(
  db: SqlClient,
  table: string
): Promise<string[]> {
  const columns = await db.query(
    sql<{ name: string }>`SELECT name FROM pragma_table_info(${table})`
  );
  return columns
    .map(({ name }) => name)
    .filter((name) => !FILLED_ON_DEVICE.has(name));
}

async function unnamedColumns(
  db: SqlClient,
  rows: Readonly<Record<string, readonly object[]>>
): Promise<string[]> {
  const unnamed: string[] = [];
  for (const [table, list] of Object.entries(rows)) {
    const needed = await columnsANewDeviceNeeds(db, table);
    unnamed.push(
      ...list.flatMap((row) =>
        needed
          .filter((name) => !Object.hasOwn(row, name))
          .map((name) => `${table}.${name}`)
      )
    );
  }
  return unnamed;
}

const WRITE = /\b(?:INSERT\s+INTO|UPDATE(?!\s+SET\b)|DELETE\s+FROM)\s+(\w+)/gi;

function noting(db: SqlClient, written: Set<string>): SqlClient {
  const note = (query: Sql<unknown>) => {
    for (const match of query.sql.matchAll(WRITE))
      written.add(String(match[1]));
  };
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (query) => {
      note(query);
      return db.query(query);
    },
    run: (query) => {
      note(query);
      return db.run(query);
    },
    prepare: (query) => db.prepare(query),
    transaction: (run, mode) => db.transaction(run, mode),
  };
}

function recordingWrites(db: SqlClient, written: Set<string>): SqlClient {
  return {
    ...noting(db, written),
    transaction: (run, mode) =>
      db.transaction((tx) => run(noting(tx, written)), mode),
  };
}

// regression: identity-push-reloads-every-query
test('identity pushes name every table identity routes write', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const ports = createHarnessAdapters({ seed: 1 });
    const written = new Set<string>();
    const announced: (readonly string[])[] = [];
    const routes = new AuthApiRoutes(
      ports.clock,
      ports.createId,
      ({ tables }) => {
        announced.push(tables);
      }
    );
    const app = new Hono<ApiHonoEnv>()
      .use('*', async (c, next) => {
        c.set('sqlClient', recordingWrites(db, written));
        c.set('authServer', SIGNED_IN);
        await next();
      })
      .route('/api', routes.build());
    const post = async (path: string) =>
      (
        await app.request(`http://api.test${path}`, {
          method: 'POST',
          headers: {
            [ANON_ID_HEADER]: DEVICE,
            Authorization: 'Bearer session-token',
          },
          body: '{}',
        })
      ).status;

    expect(await post('/api/identity/anon/ensure')).toBe(200);
    expect(await post('/api/identity/refresh')).toBe(200);

    expect(announced).toEqual([
      IDENTITY_CHANGED_TABLES,
      IDENTITY_CHANGED_TABLES,
    ]);
    const visible = [...written].filter((table) => !SERVER_ONLY.has(table));
    expect(visible).toContain('auth_devices');
    expect(
      visible.filter((table) => !IDENTITY_CHANGED_TABLES.includes(table))
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('identity routes carry row images a new device accepts and skip no-op anon ensure', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const ports = createHarnessAdapters({ seed: 2 });
    const pushes: Array<{
      readonly userIds: readonly string[];
      readonly tables: readonly string[];
      readonly rows: Readonly<Record<string, readonly object[]>> | undefined;
    }> = [];
    const routes = new AuthApiRoutes(
      ports.clock,
      ports.createId,
      async ({ userIds, tables, readRows }) => {
        pushes.push({ userIds, tables, rows: await readRows?.() });
      }
    );
    const app = new Hono<ApiHonoEnv>()
      .use('*', async (c, next) => {
        c.set('sqlClient', db);
        c.set('authServer', SIGNED_IN);
        await next();
      })
      .route('/api', routes.build());
    const post = async (path: string) =>
      (
        await app.request(`http://api.test${path}`, {
          method: 'POST',
          headers: {
            [ANON_ID_HEADER]: DEVICE,
            Authorization: 'Bearer session-token',
          },
          body: '{}',
        })
      ).status;

    expect(await post('/api/identity/anon/ensure')).toBe(200);
    expect(pushes).toHaveLength(1);
    expect(Object.keys(pushes[0]?.rows ?? {}).sort()).toEqual([
      'auth_devices',
      'auth_users',
    ]);

    expect(await post('/api/identity/anon/ensure')).toBe(200);
    expect(pushes).toHaveLength(1);

    expect(await post('/api/identity/refresh')).toBe(200);
    expect(pushes).toHaveLength(2);
    expect(Object.keys(pushes[1]?.rows ?? {}).sort()).toEqual([
      'auth_account_devices',
      'auth_devices',
      'auth_external_accounts',
      'auth_users',
    ]);

    for (const push of pushes)
      expect(await unnamedColumns(db, push.rows ?? {})).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

// regression: a-crash-after-a-sign-in-leaves-it-unannounced
test('a sign-in commits the number of its change even when nothing announces it', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const ports = createHarnessAdapters({ seed: 3 });
    const routes = new AuthApiRoutes(ports.clock, ports.createId, () =>
      Promise.reject(new Error('the server is gone'))
    );
    const app = new Hono<ApiHonoEnv>()
      .use('*', async (c, next) => {
        c.set('sqlClient', db);
        c.set('authServer', SIGNED_IN);
        await next();
      })
      .route('/api', routes.build());
    const post = async (path: string) =>
      (
        await app.request(`http://api.test${path}`, {
          method: 'POST',
          headers: {
            [ANON_ID_HEADER]: DEVICE,
            Authorization: 'Bearer session-token',
          },
          body: '{}',
        })
      ).status;
    const numberOfTheHolder = async () => {
      const [row] = await db.query(sql<{ n: number }>`
        SELECT numbers.n FROM auth_devices AS devices
        JOIN sync_engine_topic_seq AS numbers
          ON numbers.id = ${'user:'} || devices.user_id
        WHERE devices.id = ${DEVICE}
      `);
      return row?.n;
    };

    expect(await post('/api/identity/anon/ensure')).toBe(500);
    expect(await numberOfTheHolder()).toBe(1);

    expect(await post('/api/identity/anon/ensure')).toBe(200);
    expect(await numberOfTheHolder()).toBe(1);

    expect(await post('/api/identity/refresh')).toBe(500);
    expect(await numberOfTheHolder()).toBe(2);
  } finally {
    await db.disconnect();
  }
});
