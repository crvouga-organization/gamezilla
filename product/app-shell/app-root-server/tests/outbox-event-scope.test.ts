import { expect, test } from 'bun:test';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { assertProperty } from '@platform/property-shared/assert-property';
import type {
  SqlClient,
  SqlTx,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import fc from 'fast-check';

const ns = createMessageNamespace('scoped-subscriptions');
const valid = (v: unknown): v is { n: number } =>
  isPlainRecord(v) && typeof v['n'] === 'number';
const First = ns('first', valid);
const Next = ns('next', valid);
const Other = ns('other', valid);

type Inspect = (query: Sql<unknown>) => void;

function observeClient(
  db: SqlClient,
  inspect: Inspect,
  transaction: SqlClient['transaction']
): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => {
      inspect(query);
      return db.query(query);
    },
    run: (query) => {
      inspect(query);
      return db.run(query);
    },
    transaction,
  };
}

function observe(db: SqlClient, inspect: Inspect): SqlClient {
  const observeTransaction = (tx: SqlClient): SqlClient =>
    observeClient(tx, inspect, (fn) => tx.transaction(fn));
  return observeClient(db, inspect, (fn) =>
    db.transaction((tx) => fn(observeTransaction(tx)))
  );
}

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

function insertChildWithoutImage(
  tx: SqlTx,
  eventId: string,
  message: { readonly type: string; readonly payload: unknown },
  env: ChainEnv
): Promise<unknown> {
  return tx.query(sql<{ id: string }>`INSERT INTO outbox_events
          (id, type, payload, available_at, created_at, updated_at, deleted_at)
          VALUES (${eventId}, ${message.type}, ${JSON.stringify(message.payload)},
            ${env.now().toISOString()}, ${env.now().toISOString()}, ${env.now().toISOString()}, ${null}) RETURNING id`);
}

function registerChain(
  registry: OutboxConsumerRegistry,
  delivered: number[],
  env: ChainEnv,
  shape: { readonly length: number; readonly completeImages: boolean }
): void {
  const { length, completeImages } = shape;
  for (const [id, on] of [
    ['first', First],
    ['next', Next],
  ] as const)
    registry.register({
      id,
      on,
      handler: async (ctx, payload) => {
        delivered.push(payload.n);
        if (payload.n >= length) return;
        const message = Next({ n: payload.n + 1 });
        const eventId = String(payload.n + 1);
        if (completeImages)
          await new Outbox({ tx: ctx.tx, env }).send({ id: eventId, message });
        else await insertChildWithoutImage(ctx.tx, eventId, message, env);
      },
    });
}

function registerUnrelatedConsumers(registry: OutboxConsumerRegistry): void {
  for (let i = 0; i < 32; i++)
    registry.register({
      id: `extra-${i}`,
      on: Other,
      handler: async () => {
        throw new Error('An unrelated event was delivered');
      },
    });
}

async function seedRoots(db: SqlClient, env: ChainEnv): Promise<void> {
  for (const [id, message] of [
    ['1', First({ n: 1 })],
    ['foreign', Other({ n: 99 })],
  ] as const)
    await new Outbox({ tx: db, env }).send({ id, message });
}

function countExtraSubscriptions(): {
  readonly inspect: Inspect;
  readonly peak: () => number;
} {
  let peak = 0;
  return {
    inspect: (query) => {
      if (!query.sql.includes('SELECT e.id AS event_id')) return;
      const extras = query.values.filter(
        (value) => typeof value === 'string' && value.startsWith('extra-')
      ).length;
      peak = Math.max(peak, extras);
    },
    peak: () => peak,
  };
}

async function causalChain(length: number, completeImages = true) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    const registry = new OutboxConsumerRegistry();
    const delivered: number[] = [];
    const env = chainEnv();
    registerChain(registry, delivered, env, { length, completeImages });
    registerUnrelatedConsumers(registry);
    await seedRoots(db, env);
    const subscriptions = countExtraSubscriptions();
    await drainAndNotifyOutbox({
      db: observe(db, subscriptions.inspect),
      clock: { now: () => 0 },
      createId: env.createId,
      objectStore: new ObjectStoreImplInMemory(),
      consumerRegistry: registry,
      eventIds: ['1'],
      eventTypes: [First.type],
    });
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM outbox_deliveries WHERE event_id = ${'foreign'}`
      )
    ).toEqual([]);
    return { delivered, extraSubscriptions: subscriptions.peak() };
  } finally {
    await db.disconnect();
  }
}

// regression: request-outbox-expands-unrelated-subscriptions
test('a request registers only subscriptions to its known event types and captured children', async () => {
  expect(await causalChain(2)).toEqual({
    delivered: [1, 2],
    extraSubscriptions: 0,
  });
});

test('missing child type images retain every consumer rather than dropping the child', async () => {
  expect((await causalChain(2, false)).delivered).toEqual([1, 2]);
});

test('typed causal chains reach every child without expanding unrelated subscriptions', async () => {
  await assertProperty(
    'scoped outbox subscriptions',
    fc.asyncProperty(
      fc.integer({ min: 1, max: 5 }),
      fc.boolean(),
      async (length, complete) => {
        const result = await causalChain(length, complete);
        expect(result.delivered).toEqual(
          Array.from({ length }, (_, i) => i + 1)
        );
        if (complete) expect(result.extraSubscriptions).toBe(0);
      }
    )
  );
});
