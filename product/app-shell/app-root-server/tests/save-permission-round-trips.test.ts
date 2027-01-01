import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { composeSubs } from '@product/app-module-shared/compose';
import { setOutboxConsumerRegistry } from '@product/app-root-server/outbox-drain';
import { createRequestDbMiddleware } from '@product/app-root-server/request-db-middleware';
import { createServerHosts } from '@product/app-root-server/server-hosts';
import { createSyncApp } from '@product/app-root-server/sync-app';
import { AUTH_PRIVACY } from '@product/auth-shared/account-privacy';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { Hono } from 'hono';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const AT = '2026-12-13T00:00:00.000Z';
const DEVICE_READ = 'FROM auth_devices d';
const PERMISSION_READ = 'FROM client_config';
const PRIVACY_READ = 'SELECT deleted_at FROM auth_users';
const CLAIM = 'INSERT INTO sync_engine_mutations_applied';
const RECORD = 'INSERT INTO sync_engine_observability_events';
const TOPIC_NUMBER = 'INSERT INTO sync_engine_topic_seq';
const SERVER_READ = 'SELECT is_anon FROM auth_users';

type Statement = { readonly text: string; readonly wave: number };

function recordingDatabase(db: SqlClient) {
  const statements: Statement[] = [];
  let wave = 0;
  let dispatch: Promise<void> | undefined;
  const record = async <T>(text: string, run: () => Promise<T>) => {
    if (dispatch === undefined) {
      wave += 1;
      dispatch = new Promise<void>((resolve) => {
        setImmediate(() => {
          dispatch = undefined;
          resolve();
        });
      });
    }
    statements.push({ text: text.replace(/\s+/g, ' ').trim(), wave });
    await dispatch;
    return run();
  };
  const statementsOf = (inner: SqlClient): SqlClient => ({
    connect: () => inner.connect(),
    disconnect: () => Promise.resolve(),
    prepare: (q) => inner.prepare(q),
    query: (q) => record(q.sql, () => inner.query(q)),
    run: (q) => record(q.sql, () => inner.run(q)),
    transaction: (body, mode) => inner.transaction(body, mode),
  });
  const client: SqlClient = {
    ...statementsOf(db),
    transaction: (body, mode) =>
      db.transaction((tx) => body(statementsOf(tx)), mode),
  };
  const waveOf = (fragment: string): number | undefined =>
    statements.find((statement) => statement.text.includes(fragment))?.wave;
  return { client, waveOf };
}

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

function saveApp(args: {
  readonly name: string;
  readonly refusedByPrivacy: boolean;
}) {
  const ran: string[] = [];
  const mutation = defineMutation({
    name: args.name,
    args: {
      '~standard': {
        version: 1,
        vendor: 'example',
        validate: () => ({ value: {} }),
      },
    },
    async run(ctx) {
      ran.push(args.name);
      await ctx.tx.run(
        sql`UPDATE auth_devices SET updated_at = ${AT} WHERE user_id = ${ctx.env.actorId}`
      );
    },
  });
  const app = composeSubs([
    {
      name: 'save',
      tables: AUTH_TABLES,
      accountPrivacy: AUTH_PRIVACY,
      topicMap: {
        auth_devices: {
          topics: () => ['user:guest'],
          fallbackTopics: () => ['user:guest'],
        },
      },
      queries: [],
      mutations: async () => [mutation],
      accountPrivacyGuard: () => async (ctx) => {
        await ctx.tx.query(
          sql<{
            deleted_at: string | null;
          }>`SELECT deleted_at FROM auth_users WHERE id = ${ctx.env.actorId}`
        );
        await ctx.tx.run(
          sql`UPDATE auth_users SET updated_at = updated_at || '+' WHERE id = ${ctx.env.actorId}`
        );
        if (args.refusedByPrivacy)
          throw new MutationError(
            'account_deleted',
            'This account was deleted'
          );
      },
    },
  ]);
  return { app, ran };
}

async function saveServer(
  client: SqlClient,
  app: ReturnType<typeof saveApp>['app']
) {
  const ports = createHarnessAdapters({ seed: 1 });
  const consumers = new OutboxConsumerRegistry();
  setOutboxConsumerRegistry(consumers, app.topicMap);
  const server = new Hono()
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
        openSqlClient: async () => client,
        desiredClientConfig: null,
      })
    )
    .route(
      '/',
      await createSyncApp({
        app,
        outboxConsumers: consumers,
        authorizeServerMutation: async (ctx) => {
          await ctx.tx.query(
            sql<{
              is_anon: number;
            }>`SELECT is_anon FROM auth_users WHERE id = ${ctx.env.actorId}`
          );
        },
        timers: ports.timers,
        hosts: createServerHosts(),
        now: ports.clock.now,
        createId: ports.createId,
        moderation: shippedModerationRules(),
        pubsub: createInMemoryPubSub({ logger: createNoopLogger() }),
      })
    );
  return { server, ports };
}

function saveRequest(name: string, atMs: number): RequestInit {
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
          name,
          args: '{}',
          clientId: 'c-1',
          seq: 1,
          createdAt: new Date(atMs).toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  };
}

async function save(args: {
  readonly name: string;
  readonly refusedByPrivacy?: boolean;
  readonly sends?: number;
}) {
  const db = await openGuestDatabase();
  const recorded = recordingDatabase(db);
  const { app, ran } = saveApp({
    name: args.name,
    refusedByPrivacy: args.refusedByPrivacy === true,
  });
  const { server, ports } = await saveServer(recorded.client, app);
  let body: unknown;
  for (let sent = 0; sent < (args.sends ?? 1); sent += 1) {
    const response = await server.request(
      '/mutations',
      saveRequest(args.name, ports.clock.now())
    );
    body = await response.json();
  }
  const events = await db.query(
    sql<{
      event_name: string;
    }>`SELECT event_name FROM sync_engine_observability_events`
  );
  const [account] = await db.query(
    sql<{
      updated_at: string;
    }>`SELECT updated_at FROM auth_users WHERE id = ${'guest'}`
  );
  await db.disconnect();
  return {
    body,
    ran,
    events: events.map((event) => event.event_name),
    guardWrites: account?.updated_at.slice(AT.length),
    waveOf: recorded.waveOf,
  };
}

// regression: save-waits-on-each-check-in-turn
test('a cold save fetches permissions with identity and checks privacy with authorization', async () => {
  const saved = await save({ name: 'startSpace' });
  expect(saved.ran).toEqual(['startSpace']);
  expect(saved.events).toHaveLength(1);
  expect(saved.waveOf(PERMISSION_READ)).toBe(1);
  expect(saved.waveOf(DEVICE_READ)).toBe(1);
  expect(saved.waveOf(PRIVACY_READ)).toBe(2);
  expect(saved.waveOf(SERVER_READ)).toBe(2);
});

test('a save refused by its privacy check leaves only the refusal recorded', async () => {
  const refused = await save({ name: 'startSpace', refusedByPrivacy: true });
  expect(refused.body).toMatchObject({
    verdicts: [{ status: 'rejected', code: 'account_deleted' }],
  });
  expect(refused.ran).toEqual([]);
  expect(refused.events).toHaveLength(1);
});

test('a save without permission is refused for that reason before any other', async () => {
  const refused = await save({
    name: 'observatory.watchLiveSession',
    refusedByPrivacy: true,
  });
  expect(refused.body).toMatchObject({
    verdicts: [{ status: 'rejected', code: 'not_granted' }],
  });
  expect(refused.ran).toEqual([]);
  expect(refused.events).toHaveLength(1);
});

// regression: save-waits-for-its-claim-and-record
test('a save claims itself while it is checked, and logs itself while its push is numbered', async () => {
  const saved = await save({ name: 'startSpace' });
  const claim = saved.waveOf(CLAIM);
  expect(claim).toBe(2);
  expect(saved.waveOf(PRIVACY_READ)).toBe(claim);
  expect(saved.waveOf('UPDATE sync_engine_mutations_applied')).toBeUndefined();
  expect(saved.waveOf('SELECT k.keys')).toBeUndefined();
  expect(saved.waveOf(SERVER_READ)).toBe(claim);
  const numbered = saved.waveOf(TOPIC_NUMBER);
  expect(numbered).toBe(5);
  expect(saved.waveOf(RECORD)).toBe(numbered);
});

test('a save sent again runs once and keeps nothing its repeated checks wrote', async () => {
  const replayed = await save({ name: 'startSpace', sends: 2 });
  expect(replayed.body).toMatchObject({
    verdicts: [{ mutationId: 'm-1', status: 'applied' }],
  });
  expect(replayed.ran).toEqual(['startSpace']);
  expect(replayed.events).toHaveLength(1);
  expect(replayed.guardWrites).toBe('+');
});
