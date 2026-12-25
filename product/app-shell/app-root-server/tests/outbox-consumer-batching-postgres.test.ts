import { expect, test } from 'bun:test';
import { drainAndNotifyOutbox } from '@libs/app-root-server-ts/outbox-drain';
import {
  notifyCommittedPass,
  orderedPublishes,
  wrapConsumerTxWith,
} from '@libs/app-root-server-ts/outbox-drain-notify';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import {
  defineOutboxConsumer,
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import { withRememberedOutboxEvents } from '@pkgs/outbox-shared-ts/remembered-events';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { reconcileSyncEnginePostgres } from '@pkgs/sync-engine-shared-ts/reconcile-sync-engine-postgres';
import { defineTopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';
import type { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';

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
    const captures: ReturnType<typeof wrapMutationDb>[] = [];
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

async function seedNotifyCapture(raw: SqlClient) {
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
  const consumer = present(registry.get('test.notify'), 'consumer');
  const captures: ReturnType<typeof wrapMutationDb>[] = [];
  const wrapTx = wrapConsumerTxWith(
    { clock: { now: () => Date.UTC(2026, 11, 24) }, createId: () => 'id-1' },
    (wrapped) => {
      captures.push(wrapped);
    }
  );
  await raw.transaction(async (tx) => {
    const consumerTx = wrapTx(tx, consumer);
    await Promise.all([
      consumerTx.run(sql`INSERT INTO ob_t1 (id) VALUES (${'a2'})`),
      consumerTx.run(sql`INSERT INTO ob_t2 (id) VALUES (${'b2'})`),
    ]);
  });
  return { registry, captures };
}

test('notifyCommittedPass coalesces parallel topic-map lookups into one read statement', async () => {
  const raw = SqlClientImplEmulatesPostgres.open();
  await raw.connect();
  try {
    const { registry, captures } = await seedNotifyCapture(raw);
    const rec = recordingPostgresClient(raw);
    const published: string[] = [];
    const publishes = orderedPublishes();
    await notifyCommittedPass(
      {
        db: rec.client,
        clock: { now: () => Date.UTC(2026, 11, 24) },
        createId: () => 'id-2',
        pubsub: recordingPubSub(published),
        topicMap: twoTableTopicMap(),
        nextCheckpoint: () => '1',
      },
      registry,
      captures,
      { notifyUserIds: [], publishLater: publishes.later }
    );
    await publishes.sent();

    expect(published.sort()).toEqual(['room:1', 'room:2']);
    expect(
      rec.sent.some(
        (stmt) =>
          stmt.startsWith('WITH _b0 AS MATERIALIZED') &&
          stmt.includes('FROM ob_t1') &&
          stmt.includes('FROM ob_t2')
      )
    ).toBe(true);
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
    const captures: ReturnType<typeof wrapMutationDb>[] = [];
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
