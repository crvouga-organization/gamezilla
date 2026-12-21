import { CLIENT_CONFIG_TABLES } from '@libs/app-config-shared-ts/tables';
import { setOutboxConsumerRegistry } from '@libs/app-root-server-ts/outbox-drain';
import { createRequestDbMiddleware } from '@libs/app-root-server-ts/request-db-middleware';
import { createServerHosts } from '@libs/app-root-server-ts/server-hosts';
import { createSyncApp } from '@libs/app-root-server-ts/sync-app';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { composeSubs } from '@libs/sub-shared-ts/compose';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';
import { Hono } from 'hono';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const AT = '2026-12-13T00:00:00.000Z';

const Saved = createMessageNamespace('save', 'follow-on')(
  'saved',
  (value): value is { id: string } =>
    isPlainRecord(value) && typeof value['id'] === 'string'
);

const ensureDevice = defineMutation({
  name: 'ensureDevice',
  args: {
    '~standard': {
      version: 1,
      vendor: 'example',
      validate: () => ({ value: {} }),
    },
  },
  async run(ctx) {
    await new Outbox(ctx).send({
      id: 'evt-1',
      message: Saved({ id: 'evt-1' }),
    });
  },
});

type Deliver = () => Promise<void>;
type Ports = ReturnType<typeof createHarnessAdapters>;

async function openGuestDatabase() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileSqliteSchema(
    db,
    registerTables([...CLIENT_CONFIG_TABLES, ...AUTH_TABLES])
  );
  await reconcileOutbox(db);
  await db.run(
    sql`INSERT INTO auth_users (id, is_anon, created_at, updated_at) VALUES (${'guest'}, ${1}, ${AT}, ${AT})`
  );
  await db.run(
    sql`INSERT INTO auth_devices (id, user_id, created_at, updated_at) VALUES (${DEVICE_ID}, ${'guest'}, ${AT}, ${AT})`
  );
  return db;
}

function requestDatabase(db: SqlClient, ports: Ports, events: string[]) {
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
  });
}

async function syncRoutes(ports: Ports, events: string[], deliver: Deliver) {
  const composed = composeSubs([
    {
      name: 'save',
      tables: [],
      topicMap: {},
      queries: [],
      mutations: () => Promise.resolve([ensureDevice]),
    },
  ]);
  const consumers = new OutboxConsumerRegistry();
  consumers.register({
    id: 'follow-on',
    on: Saved,
    handler: async () => {
      await deliver();
      events.push('delivered');
    },
  });
  setOutboxConsumerRegistry(consumers, composed.topicMap);
  return createSyncApp({
    app: composed,
    outboxConsumers: consumers,
    timers: ports.timers,
    hosts: createServerHosts(),
    now: ports.clock.now,
    createId: ports.createId,
    moderation: shippedModerationRules(),
  });
}

function saveRequest(createdAt: string): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': DEVICE_ID,
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id: 'm-1',
          name: 'ensureDevice',
          args: '{}',
          clientId: 'c-1',
          seq: 1,
          createdAt,
          originTraceparent: null,
        },
      ],
    }),
  };
}

export async function openSaveServer(deliver: Deliver) {
  const db = await openGuestDatabase();
  const events: string[] = [];
  const ports = createHarnessAdapters({ seed: 1 });
  const app = new Hono()
    .use('*', requestDatabase(db, ports, events))
    .route('/', await syncRoutes(ports, events, deliver));
  const request = saveRequest(new Date(ports.clock.now()).toISOString());
  return {
    db,
    events,
    save: () => app.request('/mutations', request),
    saveWithBackground: (background: Promise<unknown>[]) =>
      app.request(
        '/mutations',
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
