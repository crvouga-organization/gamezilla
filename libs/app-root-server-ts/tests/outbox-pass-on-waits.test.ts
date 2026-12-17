import { expect, test } from 'bun:test';
import { drainAndNotifyOutbox } from '@libs/app-root-server-ts/outbox-drain';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';

const Moved = createMessageNamespace('delivery', 'pass-on-waits')(
  'moved',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

const NOW = Date.parse('2026-12-17T00:00:00.000Z');

async function openWorld() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileOutbox(db);
  let ids = 0;
  const createId = () => `generated-${++ids}`;
  const clock = { now: () => NOW };
  const send = (id: string) =>
    new Outbox({
      tx: db,
      env: { now: () => new Date(NOW), createId },
    }).send({ id, message: Moved({ n: 1 }) });
  return { db, createId, clock, send };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
}

// regression: outbox-delivery-waits-behind-earlier-notification
test('a delivery does not wait for an earlier one to be announced', async () => {
  const delivered: string[] = [];
  const registry = new OutboxConsumerRegistry();
  for (const id of ['first', 'second'])
    registry.register({
      id,
      on: Moved,
      handler: async () => {
        delivered.push(id);
        return { notifyUserIds: [id] };
      },
    });
  const world = await openWorld();
  const published: string[] = [];
  const answers: Array<() => void> = [];
  const pubsub: PubSub = {
    publish: (topic) => {
      published.push(topic);
      return new Promise((resolve) => answers.push(resolve));
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  try {
    await world.send('move-1');
    let finished = false;
    const drain = drainAndNotifyOutbox({
      db: world.db,
      clock: world.clock,
      createId: world.createId,
      consumerRegistry: registry,
      pubsub,
      objectStore: new ObjectStoreImplInMemory(),
    }).then((processed) => {
      finished = true;
      return processed;
    });
    await settle();
    expect(delivered).toEqual(['first', 'second']);
    expect(published).toEqual(['user:first']);
    expect(finished).toBe(false);
    answers.shift()?.();
    await settle();
    expect(published).toEqual(['user:first', 'user:second']);
    expect(finished).toBe(false);
    answers.shift()?.();
    expect(await drain).toBe(2);
  } finally {
    await world.db.disconnect();
  }
});

function countRoundTrips(inner: SqlClient) {
  let inFlight = 0;
  let trips = 0;
  const statement = async <T>(exec: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) trips += 1;
    inFlight += 1;
    try {
      await new Promise((resolve) => setImmediate(resolve));
      return await exec();
    } finally {
      inFlight -= 1;
    }
  };
  const counted = (client: SqlClient): SqlClient => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => client.prepare(q),
    query: (q) => statement(() => client.query(q)),
    run: (q) => statement(() => client.run(q)),
    transaction: (body, mode) => client.transaction(body, mode),
  });
  const db: SqlClient = {
    ...counted(inner),
    transaction: (body, mode) =>
      inner.transaction((tx) => body(counted(tx)), mode),
  };
  return { db, trips: () => trips };
}

// regression: outbox-delivery-marked-only-after-its-savepoint-answered
test('a delivery that only passes a change on is marked without waiting for its savepoint', async () => {
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'pass-on',
    on: Moved,
    handler: async () => undefined,
  });
  const world = await openWorld();
  try {
    await syncOutboxSubscriptions(world.db, {
      registry,
      clock: world.clock,
    });
    await world.send('move-1');
    const counted = countRoundTrips(world.db);
    const result = await drainOutbox({
      db: counted.db,
      clock: world.clock,
      createId: world.createId,
      registry,
      eventIds: ['move-1'],
    });
    expect(result.processed).toBe(1);
    expect(counted.trips()).toBeLessThanOrEqual(4);
  } finally {
    await world.db.disconnect();
  }
});
