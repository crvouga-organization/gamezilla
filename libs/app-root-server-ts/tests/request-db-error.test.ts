import { expect, test } from 'bun:test';
import { CLIENT_CONFIG_TABLES } from '@libs/app-config-shared-ts/tables';
import {
  createRequestDbMiddleware,
  type RequestDbMiddlewareOptions,
} from '@libs/app-root-server-ts/request-db-middleware';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';
import { Hono } from 'hono';

function requestApp(
  db: SqlClientImplBunSqlite,
  desiredClientConfig: RequestDbMiddlewareOptions['desiredClientConfig']
) {
  const ports = createHarnessAdapters({ seed: 1 });
  return new Hono()
    .use(
      '*',
      createRequestDbMiddleware(new RecordSecretStore({}), {
        ...ports,
        http: {
          fetch: async () => {
            throw new Error('unexpected HTTP');
          },
        },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: async () => null,
          getUser: async () => null,
          deleteUser: async () => {},
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => ({
          connect: () => db.connect(),
          disconnect: async () => {},
          query: (q) => db.query(q),
          run: (q) => db.run(q),
          transaction: (fn, mode) => db.transaction(fn, mode),
          prepare: (q) => db.prepare(q),
        }),
        desiredClientConfig,
      })
    )
    .get('/read', (c) => c.text('ok'))
    .get('/broken', () => {
      throw new Error('literal route failure');
    })
    .onError((error, c) => c.json({ error: error.message }, 500));
}

test('a harness request preserves a thrown database route error', async () => {
  // regression: request-finally-swallowed-route-error
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    const app = requestApp(db, {
      kind: 'complete',
      google: false,
      apple: false,
      billing: false,
      tts: false,
      googleWebClientId: null,
      pubsubUrl: null,
      permissionPolicy: {},
      billingGracePeriodMs: 0,
    });
    const response = await app.request('/broken');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'literal route failure' });
  } finally {
    await db.disconnect();
  }
});

// regression: fixture-api-overwrites-deployment-client-config
test('the first request to a fixture API preserves the deployment operator policy and live-update address', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    const before = [
      { id: 'permission_policy', value: '{"version":"operator-spec"}' },
      { id: 'pubsub_url', value: '"wss://stack.invalid/api/pubsub"' },
    ];
    for (const row of before) {
      await db.run(
        sql`INSERT INTO client_config (id, value, updated_at) VALUES (${row.id}, ${row.value}, ${'2026-11-24T23:02:03.000Z'})`
      );
    }
    expect((await requestApp(db, null).request('/read')).status).toBe(200);
    expect(
      await db.query(
        sql<{
          id: string;
          value: string;
        }>`SELECT id, value FROM client_config ORDER BY id`
      )
    ).toEqual(before);
  } finally {
    await db.disconnect();
  }
});

test('each application refreshes only the configuration it owns', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    const admin = {
      kind: 'admin',
      permissionPolicy: { version: 'staff' },
    } as const;
    const product = {
      kind: 'product',
      google: true,
      apple: false,
      billing: false,
      tts: false,
      googleWebClientId: null,
      pubsubUrl: 'wss://app.invalid/api/pubsub',
      billingGracePeriodMs: 0,
    } as const;
    for (const owner of [product, admin, product, admin]) {
      expect((await requestApp(db, owner).request('/read')).status).toBe(200);
    }
    expect(
      await db.query(
        sql<{
          id: string;
          value: string;
        }>`SELECT id, value FROM client_config WHERE id IN ('permission_policy', 'pubsub_url') ORDER BY id`
      )
    ).toEqual([
      {
        id: 'permission_policy',
        value: JSON.stringify(admin.permissionPolicy),
      },
      { id: 'pubsub_url', value: JSON.stringify(product.pubsubUrl) },
    ]);
  } finally {
    await db.disconnect();
  }
});

const COMPLETE_CONFIG = {
  kind: 'complete',
  google: false,
  apple: false,
  billing: false,
  tts: false,
  googleWebClientId: null,
  pubsubUrl: null,
  permissionPolicy: {},
  billingGracePeriodMs: 0,
} as const;

function recordingSqlClient(
  db: SqlClientImplBunSqlite,
  statements: string[]
): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => new Promise<void>(() => undefined),
    query: (q) => {
      statements.push(q.text);
      return db.query(q);
    },
    run: (q) => {
      statements.push(q.text);
      return db.run(q);
    },
    transaction: (fn, mode) => {
      statements.push('transaction');
      return db.transaction(fn, mode);
    },
    prepare: (q) => db.prepare(q),
  };
}

function readyApp(db: SqlClientImplBunSqlite, statements: string[]) {
  return new Hono()
    .use(
      '*',
      createRequestDbMiddleware(new RecordSecretStore({}), {
        ...createHarnessAdapters({ seed: 1 }),
        http: {
          fetch: async () => {
            throw new Error('unexpected HTTP');
          },
        },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: async () => null,
          getUser: async () => null,
          deleteUser: async () => {},
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => recordingSqlClient(db, statements),
        desiredClientConfig: COMPLETE_CONFIG,
      })
    )
    .get('/api/health/ready', (c) => c.text('pass'));
}

// regression: ready-probe-pays-for-cold-request-work
test('the readiness probe answers without refreshing client configuration or waiting for the database to close', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    const statements: string[] = [];
    const background: Promise<unknown>[] = [];
    const response = await readyApp(db, statements).request(
      '/api/health/ready',
      {},
      {},
      {
        waitUntil: (work: Promise<unknown>) => background.push(work),
        passThroughOnException: () => undefined,
        props: {},
      }
    );
    expect(response.status).toBe(200);
    expect(statements).toEqual([]);
    expect(background).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});

test('the pubsub health probe answers without opening a database connection', async () => {
  let opens = 0;
  const app = new Hono()
    .use(
      '*',
      createRequestDbMiddleware(new RecordSecretStore({}), {
        ...createHarnessAdapters({ seed: 1 }),
        http: {
          fetch: async () => {
            throw new Error('unexpected HTTP');
          },
        },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: async () => null,
          getUser: async () => null,
          deleteUser: async () => {},
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => {
          opens += 1;
          throw new Error('database must not open');
        },
        desiredClientConfig: COMPLETE_CONFIG,
      })
    )
    .get('/api/pubsub/health', (c) => c.body(null, 204));

  const response = await app.request('/api/pubsub/health');
  expect(response.status).toBe(204);
  expect(opens).toBe(0);
});

test('the auth providers route answers without opening a database connection', async () => {
  let opens = 0;
  const app = new Hono()
    .use(
      '*',
      createRequestDbMiddleware(new RecordSecretStore({}), {
        ...createHarnessAdapters({ seed: 1 }),
        http: {
          fetch: async () => {
            throw new Error('unexpected HTTP');
          },
        },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: async () => null,
          getUser: async () => null,
          deleteUser: async () => {},
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => {
          opens += 1;
          throw new Error('database must not open');
        },
        desiredClientConfig: COMPLETE_CONFIG,
      })
    )
    .get('/api/auth/providers', (c) =>
      c.json({ providers: ['google'], emailLinks: true })
    );

  const response = await app.request('/api/auth/providers');
  expect(response.status).toBe(200);
  expect(opens).toBe(0);
});

function sessionConfigApp(db: SqlClientImplBunSqlite, statements: string[]) {
  return new Hono()
    .use(
      '*',
      createRequestDbMiddleware(new RecordSecretStore({}), {
        ...createHarnessAdapters({ seed: 1 }),
        http: {
          fetch: async () => {
            throw new Error('unexpected HTTP');
          },
        },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: async () => null,
          getUser: async () => null,
          deleteUser: async () => {},
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => ({
          connect: () => db.connect(),
          disconnect: async () => {},
          query: (q) => {
            statements.push(q.sql);
            return db.query(q);
          },
          run: (q) => {
            statements.push(q.sql);
            return db.run(q);
          },
          transaction: (fn, mode) => {
            statements.push('transaction');
            return db.transaction(fn, mode);
          },
          prepare: (q) => db.prepare(q),
        }),
        desiredClientConfig: COMPLETE_CONFIG,
      })
    )
    .get('/api/auth/session', (c) => c.json({ ok: true }))
    .post('/api/identity/anon/ensure', (c) => c.json({ ok: true }))
    .get('/api/pubsub', (c) => c.json({ ok: true }));
}

test('cold auth and identity requests skip client_config materialization until a config-reading route runs', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    const statements: string[] = [];
    const app = sessionConfigApp(db, statements);

    expect((await app.request('/api/auth/session')).status).toBe(200);
    expect(
      (await app.request('/api/identity/anon/ensure', { method: 'POST' }))
        .status
    ).toBe(200);
    expect(statements).toEqual([]);

    expect((await app.request('/api/pubsub')).status).toBe(200);
    expect(statements.some((stmt) => stmt.includes('client_config'))).toBe(
      true
    );
  } finally {
    await db.disconnect();
  }
});

const PRODUCT_CONFIG = {
  kind: 'product',
  google: false,
  apple: false,
  billing: false,
  tts: false,
  googleWebClientId: null,
  pubsubUrl: null,
  billingGracePeriodMs: 0,
} as const;

function productQueryConfigApp(
  db: SqlClientImplBunSqlite,
  statements: string[]
) {
  return new Hono()
    .use(
      '*',
      createRequestDbMiddleware(new RecordSecretStore({}), {
        ...createHarnessAdapters({ seed: 1 }),
        http: {
          fetch: async () => {
            throw new Error('unexpected HTTP');
          },
        },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: async () => null,
          getUser: async () => null,
          deleteUser: async () => {},
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => ({
          connect: () => db.connect(),
          disconnect: async () => {},
          query: (q) => {
            statements.push(q.sql);
            return db.query(q);
          },
          run: (q) => {
            statements.push(q.sql);
            return db.run(q);
          },
          transaction: (fn, mode) => {
            statements.push('transaction');
            return db.transaction(fn, mode);
          },
          prepare: (q) => db.prepare(q),
        }),
        desiredClientConfig: PRODUCT_CONFIG,
      })
    )
    .post('/api/query', (c) => {
      statements.push('route:/api/query');
      return c.json({ responses: [] });
    });
}

test('cold product /api/query batches without clientConfig defer client_config materialization to waitUntil', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    const statements: string[] = [];
    const background: Promise<unknown>[] = [];
    const app = productQueryConfigApp(db, statements);

    const response = await app.request(
      '/api/query',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: [{ name: 'onlineSpaceHosts', params: { spaceIds: ['s1'] } }],
        }),
      },
      {},
      {
        waitUntil: (work: Promise<unknown>) => background.push(work),
        passThroughOnException: () => undefined,
        props: {},
      }
    );
    expect(response.status).toBe(200);
    expect(statements[0]).toBe('route:/api/query');
    await Promise.all(background);
    expect(statements.some((stmt) => stmt.includes('client_config'))).toBe(
      true
    );
  } finally {
    await db.disconnect();
  }
});

test('cold product /api/query batches requesting clientConfig still materialize synchronously before answering', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    const statements: string[] = [];
    const background: Promise<unknown>[] = [];
    const app = productQueryConfigApp(db, statements);

    const response = await app.request(
      '/api/query',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: [{ name: 'clientConfig', params: {} }],
        }),
      },
      {},
      {
        waitUntil: (work: Promise<unknown>) => background.push(work),
        passThroughOnException: () => undefined,
        props: {},
      }
    );
    expect(response.status).toBe(200);
    const routeIndex = statements.indexOf('route:/api/query');
    const configIndex = statements.findIndex((stmt) =>
      stmt.includes('client_config')
    );
    expect(configIndex).toBeGreaterThanOrEqual(0);
    expect(configIndex).toBeLessThan(routeIndex);
    await Promise.all(background);
  } finally {
    await db.disconnect();
  }
});
