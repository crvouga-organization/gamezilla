import { expect, test } from 'bun:test';
import { CLIENT_CONFIG_TABLES } from '@libs/app-config-shared-ts/tables';
import { createRequestDbMiddleware } from '@libs/app-root-server-ts/request-db-middleware';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';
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
          fetch: () => Promise.reject(new Error('unexpected HTTP')),
        },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: () => Promise.resolve(null),
          getUser: () => Promise.resolve(null),
          deleteUser: () => Promise.resolve(),
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: () =>
          new Promise((resolve) => {
            resolve({
              connect: () => db.connect(),
              disconnect: () => Promise.resolve(),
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
            });
          }),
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
