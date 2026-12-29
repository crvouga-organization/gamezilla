import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  defineOutboxConsumer,
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutboxPostgres } from '@platform/outbox-shared/reconcile';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { reconcileSyncEnginePostgres } from '@platform/sync-engine-shared/reconcile-sync-engine-postgres';
import { defineTopicMap } from '@platform/sync-engine-shared/topic-map';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import {
  type CapturedTransaction,
  orderedPublishes,
  publishRaisedChanges,
  raiseDeliveredChanges,
  wrapConsumerTxWith,
} from '@product/app-root-server/outbox-drain-notify';

const Tick = createMessageNamespace('outbox-batch', 'test')(
  'tick',
  (value): value is { id: string } =>
    isPlainRecord(value) && typeof value['id'] === 'string'
);

function recordingTx(tx: SqlClient, sent: string[]): SqlClient {
  return propagateRequestMeta(tx, {
    ...('dbScope' in tx && tx.dbScope !== undefined
      ? { dbScope: tx.dbScope }
      : {}),
    connect: () => tx.connect(),
    disconnect: () => tx.disconnect(),
    prepare: (q) => tx.prepare(q),
    query: (q) => {
      sent.push(q.sql.replace(/\s+/g, ' ').trim());
      return tx.query(q);
    },
    run: (q) => {
      sent.push(q.sql.replace(/\s+/g, ' ').trim());
      return tx.run(q);
    },
    transaction: (fn, mode) => tx.transaction(fn, mode),
  });
}

function recordingPostgresClient(inner: SqlClient) {
  const sent: string[] = [];
  const client: SqlClient = propagateRequestMeta(inner, {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => {
      sent.push(q.sql.replace(/\s+/g, ' ').trim());
      return inner.query(q);
    },
    run: (q) => {
      sent.push(q.sql.replace(/\s+/g, ' ').trim());
      return inner.run(q);
    },
    transaction: (fn, mode) =>
      inner.transaction((tx) => fn(recordingTx(tx, sent)), mode),
  });
  return { client, sent };
}

async function seedConsumerTables(raw: SqlClient): Promise<void> {
  await raw.run(
    sql`CREATE TABLE ob_waiting (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  await raw.run(
    sql`CREATE TABLE ob_owners (id TEXT PRIMARY KEY, available BOOLEAN NOT NULL, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  await raw.run(
    sql`CREATE TABLE ob_notes (id TEXT PRIMARY KEY, body TEXT NOT NULL, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  await raw.run(
    sql`INSERT INTO ob_waiting (id, owner_id) VALUES (${'w1'}, ${'u1'})`
  );
  await raw.run(
    sql`INSERT INTO ob_owners (id, available) VALUES (${'u1'}, ${true})`
  );
}

test('wrapConsumerTxWith coalesces concurrent reads and disjoint writes inside outbox consumer transactions', async () => {
  const raw = SqlClientImplEmulatesPostgres.open();
  await raw.connect();
  try {
    await seedConsumerTables(raw);
    const rec = recordingPostgresClient(raw);
    const registry = new OutboxConsumerRegistry();
    registry.register(
      defineOutboxConsumer({
        id: 'test.consumer',
        on: Tick,
        handler: async () => undefined,
      })
    );
    const consumer = present(registry.get('test.consumer'), 'consumer');
    const captures: CapturedTransaction[] = [];
    const wrapTx = wrapConsumerTxWith(
      { clock: { now: () => Date.UTC(2026, 11, 24) }, createId: () => 'id-1' },
      (wrapped) => {
        captures.push(wrapped);
      }
    );

    await rec.client.transaction(async (tx) => {
      const consumerTx = wrapTx(tx, consumer);
      const [waiting, owners, inserted] = await Promise.all([
        consumerTx.query(
          sql<{
            id: string;
          }>`SELECT id FROM ob_waiting WHERE deleted_at IS NULL`
        ),
        consumerTx.query(
          sql<{
            id: string;
          }>`SELECT id FROM ob_owners WHERE available = ${true}`
        ),
        consumerTx.run(
          sql`INSERT INTO ob_notes (id, body) VALUES (${'n1'}, ${'hello'})`
        ),
      ]);
      expect(waiting).toEqual([{ id: 'w1' }]);
      expect(owners).toEqual([{ id: 'u1' }]);
      expect(inserted.changes).toBe(1);
    });

    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toMatch(/^WITH _b0 AS MATERIALIZED \(/);
    expect(rec.sent[0]).toContain('FROM ob_waiting');
    expect(rec.sent[0]).toContain('FROM ob_owners');
    expect(rec.sent[0]).toContain('INSERT INTO ob_notes');
    expect(captures).toHaveLength(1);
  } finally {
    await raw.disconnect();
  }
});

function recordingPubSub(published: string[]): PubSub {
  return {
    publish: async (topic) => {
      published.push(topic);
    },
    publishBatch: async (messages) => {
      for (const m of messages) published.push(m.topic);
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

function twoTableTopicMap() {
  return defineTopicMap({
    ob_t1: {
      topics: () => [],
      async topicsByRow(rows, _ctx, db) {
        await db?.query(sql<{ id: string }>`SELECT id FROM ob_t1`);
        return rows.map(() => ['room:1']);
      },
    },
    ob_t2: {
      topics: () => [],
      async topicsByRow(rows, _ctx, db) {
        await db?.query(sql<{ id: string }>`SELECT id FROM ob_t2`);
        return rows.map(() => ['room:2']);
      },
    },
  });
}

async function seedNotifyTables(raw: SqlClient) {
  await reconcileSyncEnginePostgres(raw);
  await raw.run(
    sql`CREATE TABLE ob_t1 (id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  await raw.run(
    sql`CREATE TABLE ob_t2 (id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  await raw.run(sql`INSERT INTO ob_t1 (id) VALUES (${'a'})`);
  await raw.run(sql`INSERT INTO ob_t2 (id) VALUES (${'b'})`);
  const registry = new OutboxConsumerRegistry();
  registry.register(
    defineOutboxConsumer({
      id: 'test.notify',
      on: Tick,
      handler: async () => undefined,
    })
  );
  return registry;
}

test('a delivery raises the numbers of what it changed in one read and one write of its own transaction', async () => {
  const raw = SqlClientImplEmulatesPostgres.open();
  await raw.connect();
  try {
    const registry = await seedNotifyTables(raw);
    const consumer = present(registry.get('test.notify'), 'consumer');
    const rec = recordingPostgresClient(raw);
    const time = {
      clock: { now: () => Date.UTC(2026, 11, 24) },
      createId: () => 'id-1',
    };
    let captured: CapturedTransaction | undefined;
    const wrapTx = wrapConsumerTxWith(time, (transaction) => {
      captured = transaction;
    });
    const raised = await rec.client.transaction(async (tx) => {
      const consumerTx = wrapTx(tx, consumer);
      await Promise.all([
        consumerTx.run(sql`INSERT INTO ob_t1 (id) VALUES (${'a2'})`),
        consumerTx.run(sql`INSERT INTO ob_t2 (id) VALUES (${'b2'})`),
      ]);
      const { transaction, getCapture } = present(captured, 'transaction');
      return raiseDeliveredChanges(
        { ...time, topicMap: twoTableTopicMap() },
        registry,
        { transaction, capture: getCapture(), notifyUserIds: [] }
      );
    });

    expect(raised.numbers).toEqual(
      new Map([
        ['room:1', '1'],
        ['room:2', '1'],
      ])
    );
    const [writes, reads, numbers] = rec.sent;
    expect(rec.sent).toHaveLength(3);
    expect(writes).toContain('INSERT INTO ob_t1');
    expect(reads).toStartWith('WITH _b0 AS MATERIALIZED');
    expect(reads).toContain('FROM ob_t1');
    expect(reads).toContain('FROM ob_t2');
    expect(numbers).toContain('INSERT INTO sync_engine_topic_seq');

    const published: string[] = [];
    const publishes = orderedPublishes();
    publishRaisedChanges(
      { pubsub: recordingPubSub(published), nextCheckpoint: () => '1' },
      raised,
      publishes.later
    );
    await publishes.sent();
    expect(published.sort()).toEqual(['room:1', 'room:2']);
    expect(rec.sent).toHaveLength(3);
  } finally {
    await raw.disconnect();
  }
});

async function seedOutboxFanoutRegistry(
  raw: SqlClient,
  clock: { readonly now: () => number }
) {
  await reconcileOutboxPostgres(raw);
  await seedConsumerTables(raw);
  const registry = new OutboxConsumerRegistry();
  registry.register(
    defineOutboxConsumer({
      id: 'test.outbox-fanout',
      on: Tick,
      handler: async () => undefined,
    })
  );
  await syncOutboxSubscriptions(raw, { clock, registry });
  return present(registry.get('test.outbox-fanout'), 'consumer');
}

test('wrapConsumerTxWith coalesces concurrent Outbox.send calls alongside state writes into one statement', async () => {
  const raw = SqlClientImplEmulatesPostgres.open();
  await raw.connect();
  try {
    const clock = { now: () => Date.UTC(2026, 11, 24) };
    const consumer = await seedOutboxFanoutRegistry(raw, clock);
    const rec = recordingPostgresClient(raw);
    const captures: CapturedTransaction[] = [];
    const wrapTx = wrapConsumerTxWith({ clock, createId: () => 'id-1' }, (w) =>
      captures.push(w)
    );

    await rec.client.transaction(async (tx) => {
      const consumerTx = wrapTx(tx, consumer);
      const outbox = new Outbox({
        tx: consumerTx,
        env: { now: () => new Date(clock.now()), createId: () => 'evt-gen' },
      });
      await Promise.all([
        consumerTx.run(
          sql`INSERT INTO ob_notes (id, body) VALUES (${'n-fanout'}, ${'saved'})`
        ),
        outbox.send({ id: 'evt-1', message: Tick({ id: '1' }) }),
        outbox.send({ id: 'evt-2', message: Tick({ id: '2' }) }),
        outbox.send({ id: 'evt-3', message: Tick({ id: '3' }) }),
      ]);
    });

    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toContain('INSERT INTO ob_notes');
    expect(rec.sent[0]).toContain('INSERT INTO outbox_events');
    expect(rec.sent[0]).toContain('INSERT INTO outbox_deliveries');

    const [storedEvents, storedDeliveries] = await Promise.all([
      raw.query(sql<{ id: string }>`SELECT id FROM outbox_events ORDER BY id`),
      raw.query(
        sql<{
          event_id: string;
        }>`SELECT event_id FROM outbox_deliveries ORDER BY event_id`
      ),
    ]);
    expect(storedEvents.map((row) => row.id)).toEqual([
      'evt-1',
      'evt-2',
      'evt-3',
    ]);
    expect(storedDeliveries.map((row) => row.event_id)).toEqual([
      'evt-1',
      'evt-2',
      'evt-3',
    ]);
  } finally {
    await raw.disconnect();
  }
});

test('drainAndNotifyOutbox coalesces remembered pass-on check, missing-delivery check, and lease claim into one Postgres statement', async () => {
  const raw = SqlClientImplEmulatesPostgres.open();
  await raw.connect();
  try {
    await reconcileOutboxPostgres(raw);
    const clock = { now: () => Date.UTC(2026, 11, 24) };
    let seq = 0;
    const createId = () => `del-${String(++seq)}`;
    const delivered: string[] = [];
    const registry = new OutboxConsumerRegistry();
    registry.register(
      defineOutboxPassOn({
        id: 'test.pass-on',
        on: Tick,
        passOn: async (_ctx, payload) => {
          delivered.push(payload.id);
        },
      })
    );
    await syncOutboxSubscriptions(raw, { clock, registry });

    const rec = recordingPostgresClient(raw);
    await withRememberedOutboxEvents(async () => {
      await new Outbox({
        tx: raw,
        env: { now: () => new Date(clock.now()), createId },
      }).send({ id: 'pass-1', message: Tick({ id: 'room-42' }) });

      const processed = await drainAndNotifyOutbox({
        db: rec.client,
        clock,
        createId,
        consumerRegistry: registry,
        eventIds: ['pass-1'],
        pubsub: null,
        objectStore: new ObjectStoreImplInMemory(),
      });
      expect(processed).toBe(1);
    });

    expect(delivered).toEqual(['room-42']);
    expect(
      rec.sent.some(
        (stmt) =>
          stmt.startsWith('WITH _b0 AS MATERIALIZED') &&
          stmt.includes('FROM outbox_events') &&
          stmt.includes('raw_expected') &&
          stmt.includes('UPDATE outbox_deliveries')
      )
    ).toBe(true);
    expect(
      rec.sent.filter((stmt) => stmt.includes('SET claimed_until'))
    ).toHaveLength(1);
  } finally {
    await raw.disconnect();
  }
});
