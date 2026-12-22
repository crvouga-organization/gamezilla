import { expect, test } from 'bun:test';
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
import {
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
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
const AT = '2026-12-22T11:15:59.632Z';

const SpaceStopped = createMessageNamespace('space', 'recovery-test')(
  'stopped',
  (value): value is { readonly id: string } =>
    isPlainRecord(value) && typeof value['id'] === 'string'
);

const stopSpace = defineMutation({
  name: 'stopSpace',
  args: {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate: () => ({ value: {} }),
    },
  },
  async run(ctx) {
    await new Outbox(ctx).send({
      id: 'evt-stop-1',
      message: SpaceStopped({ id: 'evt-stop-1' }),
    });
  },
});

async function openTestDb() {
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

type FailureMode = 'none' | 'after-commit' | 'after-lease';

function failingRequestConnection(
  db: SqlClient,
  mode: FailureMode,
  events: string[]
): SqlClient {
  let broken = false;
  let committed = false;
  const breakIf = (condition: boolean) => {
    if (condition) broken = true;
    if (broken) {
      throw new Error('Connection terminated unexpectedly');
    }
  };
  return {
    connect: () => db.connect(),
    disconnect: async () => {
      events.push('primary:disconnect');
    },
    query: async (q) => {
      breakIf(mode === 'after-commit' && committed);
      return db.query(q);
    },
    run: async (q) => {
      breakIf(
        (mode === 'after-commit' && committed) ||
          (mode === 'after-lease' &&
            committed &&
            q.sql.includes('SET processed_at'))
      );
      return db.run(q);
    },
    prepare: (q) => db.prepare(q),
    transaction: async (fn, txMode) => {
      breakIf(mode === 'after-commit' && committed);
      const out = await db.transaction(fn, txMode);
      committed = true;
      return out;
    },
  };
}

function freshConnection(db: SqlClient, events: string[]): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: async () => {
      events.push('fresh:disconnect');
    },
    query: (q) => db.query(q),
    run: (q) => db.run(q),
    prepare: (q) => db.prepare(q),
    transaction: (fn, txMode) => db.transaction(fn, txMode),
  };
}

async function sendStopSpaceMutation(
  request: (
    path: string,
    init: RequestInit,
    env: Record<string, never>,
    ctx: {
      waitUntil: (work: Promise<unknown>) => void;
      passThroughOnException: () => void;
      props: Record<string, never>;
    }
  ) => Response | Promise<Response>,
  nowMs: number
) {
  const background: Promise<unknown>[] = [];
  const res = await request(
    '/mutations',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': DEVICE_ID,
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'm-stop-1',
            name: 'stopSpace',
            args: '{}',
            clientId: 'c-1',
            seq: 1,
            createdAt: new Date(nowMs).toISOString(),
            originTraceparent: null,
          },
        ],
      }),
    },
    {},
    {
      waitUntil: (work: Promise<unknown>) => background.push(work),
      passThroughOnException: () => undefined,
      props: {},
    }
  );
  expect(res.status).toBe(200);
  await Promise.all(background);
}

function createRecoveryConsumers(events: string[]): OutboxConsumerRegistry {
  const consumers = new OutboxConsumerRegistry();
  consumers.register(
    defineOutboxPassOn({
      id: 'spaces-room-membership',
      on: SpaceStopped,
      passOn: async () => {
        events.push('passOn:spaces');
      },
    })
  );
  consumers.register(
    defineOutboxPassOn({
      id: 'chess.match-room-membership',
      on: SpaceStopped,
      passOn: async () => {
        events.push('passOn:match');
      },
    })
  );
  return consumers;
}

function createRecoveryMiddleware(
  ports: ReturnType<typeof createHarnessAdapters>,
  openSqlClient: () => Promise<SqlClient>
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
    desiredClientConfig: null,
    openSqlClient,
  });
}

async function openRecoveryApp(mode: FailureMode) {
  const db = await openTestDb();
  const events: string[] = [];
  const ports = createHarnessAdapters({ seed: 7 });
  let opened = 0;
  const middleware = createRecoveryMiddleware(ports, async () => {
    opened += 1;
    events.push(`open:${opened}`);
    return opened === 1
      ? failingRequestConnection(db, mode, events)
      : freshConnection(db, events);
  });
  const composed = composeSubs([
    {
      name: 'spaces-recovery',
      tables: [],
      topicMap: {},
      queries: [],
      mutations: async () => [stopSpace],
    },
  ]);
  const consumers = createRecoveryConsumers(events);
  setOutboxConsumerRegistry(consumers, composed.topicMap);
  const sync = await createSyncApp({
    app: composed,
    outboxConsumers: consumers,
    timers: ports.timers,
    hosts: createServerHosts(),
    now: ports.clock.now,
    createId: ports.createId,
    moderation: shippedModerationRules(),
  });
  const app = new Hono().use('*', middleware).route('/', sync);
  return {
    db,
    events,
    opened: () => opened,
    sendMutation: () =>
      sendStopSpaceMutation(
        (path, init, env, ctx) => app.request(path, init, env, ctx),
        ports.clock.now()
      ),
  };
}

async function deliveryRows(db: SqlClient) {
  return db.query(sql<{
    readonly consumer_id: string;
    readonly attempts: number;
    readonly processed_at: string | null;
    readonly claimed_until: string | null;
  }>`
    SELECT consumer_id, attempts, processed_at, claimed_until
      FROM outbox_deliveries
     WHERE event_id = ${'evt-stop-1'}
     ORDER BY consumer_id ASC
  `);
}

test('recovers foreground outbox delivery on a fresh connection when the request connection fails right after commit', async () => {
  const harness = await openRecoveryApp('after-commit');
  try {
    await harness.sendMutation();
    expect(harness.opened()).toBe(2);
    expect(harness.events).toContain('fresh:disconnect');
    const rows = await deliveryRows(harness.db);
    expect(rows.map((r) => r.consumer_id)).toEqual([
      'chess.match-room-membership',
      'spaces-room-membership',
    ]);
    for (const row of rows) {
      expect(row.attempts).toBe(0);
      expect(row.processed_at).not.toBeNull();
      expect(row.claimed_until).toBeNull();
    }
  } finally {
    await harness.db.disconnect();
  }
});

test('releases held leases and finishes foreground outbox delivery on a fresh connection when the request connection fails after leasing', async () => {
  const harness = await openRecoveryApp('after-lease');
  try {
    await harness.sendMutation();
    expect(harness.opened()).toBe(2);
    expect(harness.events).toContain('fresh:disconnect');
    const rows = await deliveryRows(harness.db);
    expect(rows.map((r) => r.consumer_id)).toEqual([
      'chess.match-room-membership',
      'spaces-room-membership',
    ]);
    for (const row of rows) {
      expect(row.attempts).toBe(0);
      expect(row.processed_at).not.toBeNull();
      expect(row.claimed_until).toBeNull();
    }
  } finally {
    await harness.db.disconnect();
  }
});

test('opens only one database connection when post-commit foreground outbox delivery succeeds on the request connection', async () => {
  const harness = await openRecoveryApp('none');
  try {
    await harness.sendMutation();
    expect(harness.opened()).toBe(1);
    const rows = await deliveryRows(harness.db);
    expect(rows.every((r) => r.processed_at !== null)).toBe(true);
  } finally {
    await harness.db.disconnect();
  }
});
