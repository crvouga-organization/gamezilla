import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import fc from 'fast-check';

const Step = createMessageNamespace('notification-chain')(
  'step',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

type ChainEnv = {
  readonly now: () => Date;
  readonly createId: () => string;
};

function chainEnv(): ChainEnv {
  let nextId = 0;
  return {
    now: () => new Date(0),
    createId: () => `generated-${++nextId}`,
  };
}

function stepRegistry(
  order: string[],
  length: number,
  env: ChainEnv
): OutboxConsumerRegistry {
  const consumerRegistry = new OutboxConsumerRegistry();
  consumerRegistry.register({
    id: 'chain',
    on: Step,
    handler: async (ctx, payload) => {
      order.push(`deliver:${payload.n}`);
      if (payload.n < length)
        await new Outbox({ tx: ctx.tx, env }).send({
          id: String(payload.n + 1),
          message: Step({ n: payload.n + 1 }),
        });
      return { notifyUserIds: ['alice'] };
    },
  });
  return consumerRegistry;
}

function recordingPubSub(order: string[]): PubSub {
  return {
    publish: async () => {
      order.push(
        `push:${order.filter((entry) => entry.startsWith('push:')).length + 1}`
      );
    },
    subscribe: () => () => {},
    status: () => 'connected',
    onStatus: () => () => {},
    close: () => {},
  };
}

async function notificationOrder(
  length: number,
  scoped = false
): Promise<string[]> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const order: string[] = [];
    const env = chainEnv();
    const consumerRegistry = stepRegistry(order, length, env);
    if (scoped)
      await new Outbox({ tx: db, env }).send({
        id: 'foreign',
        message: Step({ n: 99 }),
      });
    await new Outbox({ tx: db, env }).send({
      id: '1',
      message: Step({ n: 1 }),
    });
    await drainAndNotifyOutbox({
      db,
      clock: { now: () => 0 },
      createId: env.createId,
      consumerRegistry,
      ...(scoped ? { eventIds: ['1'] } : {}),
      pubsub: recordingPubSub(order),
      objectStore: new ObjectStoreImplInMemory(),
    });
    if (scoped)
      expect(
        await db.query(
          sql<{
            event_id: string;
          }>`SELECT event_id FROM outbox_deliveries WHERE event_id = ${'foreign'}`
        )
      ).toEqual([]);
    return order;
  } finally {
    await db.disconnect();
  }
}

// regression: outbox-notifications-wait-for-whole-drain
test('the first committed result is pushed before the following delivery runs', async () => {
  expect(await notificationOrder(2)).toEqual([
    'deliver:1',
    'push:1',
    'deliver:2',
    'push:2',
  ]);
});

test('each committed pass is published before the next pass in any bounded chain', async () => {
  await assertProperty(
    'outbox pass notification order',
    fc.asyncProperty(
      fc.integer({ min: 1, max: 5 }),
      fc.boolean(),
      async (length, scoped) => {
        expect(await notificationOrder(length, scoped)).toEqual(
          Array.from({ length }, (_, index) => [
            `deliver:${index + 1}`,
            `push:${index + 1}`,
          ]).flat()
        );
      }
    ),
    { numRuns: 20, maxRuns: 20 }
  );
}, 15_000);

// regression: mutation-drains-unrelated-outbox-backlog
// regression: request-outbox-registration-scans-backlog
test('a request follows its causal chain without registering or delivering unrelated backlog', async () => {
  expect(await notificationOrder(2, true)).toEqual([
    'deliver:1',
    'push:1',
    'deliver:2',
    'push:2',
  ]);
});

function serverThatDies(db: SqlClient, after: () => boolean): SqlClient {
  const alive = <T>(run: () => Promise<T>): Promise<T> =>
    after() ? Promise.reject(new Error('the server is gone')) : run();
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => alive(() => db.query(query)),
    run: (query) => alive(() => db.run(query)),
    transaction: (body, mode) => alive(() => db.transaction(body, mode)),
  };
}

// regression: a-crash-after-the-commit-leaves-a-change-unannounced
test('a server that dies right after a delivery leaves the change with its number', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const order: string[] = [];
    const env = chainEnv();
    await new Outbox({ tx: db, env }).send({
      id: '1',
      message: Step({ n: 1 }),
    });
    await drainAndNotifyOutbox({
      db: serverThatDies(db, () => order.includes('deliver:1')),
      clock: { now: () => 0 },
      createId: env.createId,
      consumerRegistry: stepRegistry(order, 1, env),
      pubsub: {
        ...recordingPubSub(order),
        publish: () => Promise.reject(new Error('the server is gone')),
      },
      objectStore: new ObjectStoreImplInMemory(),
    }).catch(() => undefined);

    expect(order).toEqual(['deliver:1']);
    expect(
      await db.query(
        sql<{
          id: string;
          n: number;
        }>`SELECT id, n FROM sync_engine_topic_seq WHERE id = ${'user:alice'}`
      )
    ).toEqual([{ id: 'user:alice', n: 1 }]);
  } finally {
    await db.disconnect();
  }
});
