import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { createRequestDbMiddleware } from '@product/app-root-server/request-db-middleware';
import { Hono } from 'hono';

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
  };
}

function createSyncConfigApp(
  db: SqlClientImplBunSqlite,
  statements: string[],
  onRoute: (statementsSoFar: readonly string[]) => void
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
        openSqlClient: async () => recordingSqlClient(db, statements),
        desiredClientConfig: COMPLETE_CONFIG,
      })
    )
    .post('/api/query', (c) => {
      onRoute([...statements]);
      return c.json({ ok: true });
    })
    .get('/api/blobs/:id', (c) => {
      onRoute([...statements]);
      return c.json({ ok: true });
    })
    .get('/api/room', (c) => {
      onRoute([...statements]);
      return c.body(null, 204);
    })
    .post('/api/room/ticket', (c) => {
      onRoute([...statements]);
      return c.json({ ok: true });
    })
    .get('/api/pubsub', (c) => {
      onRoute([...statements]);
      return c.body(null, 200);
    });
}

async function runColdRequest(args: {
  readonly db: SqlClientImplBunSqlite;
  readonly path: string;
  readonly init: RequestInit;
}) {
  const statements: string[] = [];
  const background: Promise<unknown>[] = [];
  let beforeHandler: readonly string[] = ['unset'];
  const app = createSyncConfigApp(args.db, statements, (seen) => {
    beforeHandler = seen;
  });
  const response = await app.request(
    args.path,
    args.init,
    {},
    {
      waitUntil: (work: Promise<unknown>) => background.push(work),
      passThroughOnException: () => undefined,
      props: {},
    }
  );
  return { response, statements, beforeHandler, background };
}

test('cold non-clientConfig POST /api/query defers client_config materialization to waitUntil', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const body = JSON.stringify({
      queries: [{ name: 'onlineSpaceHosts', params: { spaceIds: ['s-1'] } }],
    });
    const run = await runColdRequest({
      db,
      path: '/api/query',
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': String(body.length),
        },
        body,
      },
    });
    expect(run.response.status).toBe(200);
    expect(run.beforeHandler).toEqual([]);
    expect(run.background).toHaveLength(1);
    await Promise.all(run.background);
    expect(run.statements.some((stmt) => stmt.includes('client_config'))).toBe(
      true
    );
  } finally {
    await db.disconnect();
  }
});

test('cold /api/blobs defers client_config materialization while non-worker POST /api/query materializes inline', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const blobRun = await runColdRequest({
      db,
      path: '/api/blobs/blob-1',
      init: { method: 'GET' },
    });
    expect(blobRun.response.status).toBe(200);
    expect(blobRun.beforeHandler).toEqual([]);
    await Promise.all(blobRun.background);
    expect(
      blobRun.statements.some((stmt) => stmt.includes('client_config'))
    ).toBe(true);

    const startupStatements: string[] = [];
    let beforeInline: readonly string[] = [];
    const inlineApp = createSyncConfigApp(db, startupStatements, (seen) => {
      beforeInline = seen;
    });
    const startupBody = JSON.stringify({
      queries: [{ name: 'clientConfig', params: {} }],
    });
    const inlineResponse = await inlineApp.request('/api/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(startupBody.length),
      },
      body: startupBody,
    });
    expect(inlineResponse.status).toBe(200);
    expect(beforeInline.some((stmt) => stmt.includes('client_config'))).toBe(
      true
    );
  } finally {
    await db.disconnect();
  }
});

test('cold /api/room and /api/room/ticket defer client_config materialization to waitUntil', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const roomRun = await runColdRequest({
      db,
      path: '/api/room?topic=space%3Athe-space',
      init: { method: 'GET' },
    });
    expect(roomRun.response.status).toBe(204);
    expect(roomRun.beforeHandler).toEqual([]);
    await Promise.all(roomRun.background);
    expect(
      roomRun.statements.some((stmt) => stmt.includes('client_config'))
    ).toBe(true);

    const ticketRun = await runColdRequest({
      db,
      path: '/api/room/ticket',
      init: { method: 'POST' },
    });
    expect(ticketRun.response.status).toBe(200);
    expect(ticketRun.beforeHandler).toEqual([]);
    await Promise.all(ticketRun.background);
    expect(
      ticketRun.statements.some((stmt) => stmt.includes('client_config'))
    ).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('cold /api/pubsub defers client_config materialization to waitUntil', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(CLIENT_CONFIG_TABLES));
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const pubsubRun = await runColdRequest({
      db,
      path: '/api/pubsub',
      init: { method: 'GET' },
    });
    expect(pubsubRun.response.status).toBe(200);
    expect(pubsubRun.beforeHandler).toEqual([]);
    expect(pubsubRun.background).toHaveLength(1);
    await Promise.all(pubsubRun.background);
    expect(
      pubsubRun.statements.some((stmt) => stmt.includes('client_config'))
    ).toBe(true);
  } finally {
    await db.disconnect();
  }
});
