import { expect, test } from 'bun:test';
import { buildAuthApiRoutes } from '@product/app-root-server/auth-api-routes';
import { createRequestDbMiddleware } from '@product/app-root-server/request-db-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { Hono } from 'hono';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';

async function openDatabase() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileSqliteSchema(db, registerTables([...AUTH_TABLES]));
  return db;
}

function recordingPubSub(
  events: string[],
  publish: () => Promise<void>
): PubSub {
  return {
    publish: async () => {
      await publish();
      events.push('published');
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

function requestDatabase(
  db: SqlClient,
  ports: ReturnType<typeof createHarnessAdapters>,
  events: string[],
  pubsub: PubSub
) {
  return createRequestDbMiddleware(new RecordSecretStore({}), {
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
      disconnect: async () => {
        events.push('disconnected');
      },
      query: (q) => db.query(q),
      run: (q) => db.run(q),
      transaction: (fn, mode) => db.transaction(fn, mode),
      prepare: (q) => db.prepare(q),
    }),
    desiredClientConfig: null,
    pubsub,
  });
}

async function openSignInServer(publish: () => Promise<void>) {
  const db = await openDatabase();
  const events: string[] = [];
  const pubsub = recordingPubSub(events, publish);
  const ports = createHarnessAdapters({ seed: 1 });
  const app = new Hono()
    .use('*', requestDatabase(db, ports, events, pubsub))
    .route(
      '/',
      buildAuthApiRoutes({ ...ports, events: pubsub }, () => 'checkpoint-1')
    );
  const request: RequestInit = {
    method: 'POST',
    headers: { 'x-anon-id': DEVICE_ID },
    body: JSON.stringify({ forceNew: false }),
  };
  return {
    db,
    events,
    signIn: () => app.request('/identity/anon/ensure', request),
    signInWithBackground: (background: Promise<unknown>[]) =>
      app.request(
        '/identity/anon/ensure',
        request,
        {},
        {
          waitUntil: (work: Promise<unknown>) => background.push(work),
          passThroughOnException: () => undefined,
          props: {},
        }
      ),
  };
}

// regression: sign-in-waited-on-the-change-notification
test('a sign-in is answered while its change notification is still publishing', async () => {
  const gate = Promise.withResolvers<void>();
  const server = await openSignInServer(() => gate.promise);
  try {
    const background: Promise<unknown>[] = [];
    const response = await server.signInWithBackground(background);
    expect(response.status).toBe(200);
    expect(server.events).toEqual([]);

    gate.resolve();
    await Promise.all(background);
    expect(server.events).toEqual(['published', 'disconnected']);
  } finally {
    await server.db.disconnect();
  }
});

test('a host that cannot work after answering publishes before it answers', async () => {
  const server = await openSignInServer(async () => {});
  try {
    const response = await server.signIn();
    expect(response.status).toBe(200);
    expect(server.events).toEqual(['published', 'disconnected']);
  } finally {
    await server.db.disconnect();
  }
});
