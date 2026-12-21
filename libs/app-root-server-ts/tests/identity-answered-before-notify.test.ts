import { expect, test } from 'bun:test';
import { buildAuthApiRoutes } from '@libs/app-root-server-ts/auth-api-routes';
import { createRequestDbMiddleware } from '@libs/app-root-server-ts/request-db-middleware';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';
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
          disconnect: () => {
            events.push('disconnected');
            return Promise.resolve();
          },
          query: (q) => db.query(q),
          run: (q) => db.run(q),
          transaction: (fn, mode) => db.transaction(fn, mode),
          prepare: (q) => db.prepare(q),
        });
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
  const gate = Promise.withResolvers<undefined>();
  const server = await openSignInServer(
    () =>
      new Promise<void>((resolve) => {
        resolve(gate.promise);
      })
  );
  try {
    const background: Promise<unknown>[] = [];
    const response = await server.signInWithBackground(background);
    expect(response.status).toBe(200);
    expect(server.events).toEqual([]);

    gate.resolve(undefined);
    await Promise.all(background);
    expect(server.events).toEqual(['published', 'disconnected']);
  } finally {
    await server.db.disconnect();
  }
});

test('a host that cannot work after answering publishes before it answers', async () => {
  const server = await openSignInServer(() => Promise.resolve());
  try {
    const response = await server.signIn();
    expect(response.status).toBe(200);
    expect(server.events).toEqual(['published', 'disconnected']);
  } finally {
    await server.db.disconnect();
  }
});
