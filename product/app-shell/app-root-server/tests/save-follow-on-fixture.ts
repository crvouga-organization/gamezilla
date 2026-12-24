import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { setOutboxConsumerRegistry } from '@product/app-root-server/outbox-drain';
import { createRequestDbMiddleware } from '@product/app-root-server/request-db-middleware';
import { createServerHosts } from '@product/app-root-server/server-hosts';
import { createSyncApp } from '@product/app-root-server/sync-app';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { composeSubs } from '@product/app-module-shared/compose';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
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
  });
}

async function syncRoutes(ports: Ports, events: string[], deliver: Deliver) {
  const composed = composeSubs([
    {
      name: 'save',
      tables: [],
      topicMap: {},
      queries: [],
      mutations: async () => [ensureDevice],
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
