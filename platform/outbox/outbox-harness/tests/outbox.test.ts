import { describe, expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import {
  defineOutboxConsumer,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';

const ns = createMessageNamespace('outbox', 'test');

type PingPayload = { readonly n: number };

function isPing(p: unknown): p is PingPayload {
  return isPlainRecord(p) && typeof p['n'] === 'number';
}

const Ping = ns('ping', isPing);

async function futureEventWaitsForAvailability(): Promise<void> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileOutbox(db);
  let now = Date.parse('2026-10-01T00:00:00.000Z');
  const clock = { now: () => now };
  const createId = () => 'scheduled-event';
  const registry = new OutboxConsumerRegistry();
  const seen: number[] = [];
  registry.register({
    id: 'scheduled',
    on: Ping,
    handler: async (_ctx, payload) => {
      seen.push(payload.n);
    },
  });
  await new Outbox({
    tx: db,
    env: { now: () => new Date(now), createId },
  }).send({ id: 'scheduled-event', message: Ping({ n: 7 }) });
  await db.run(
    sql`UPDATE outbox_events SET available_at = ${'2026-10-31T00:00:00.000Z'} WHERE id = ${'scheduled-event'}`
  );
  expect((await drainOutbox({ db, clock, createId, registry })).processed).toBe(
    0
  );
  expect(seen).toEqual([]);
  now = Date.parse('2026-10-31T00:00:00.000Z');
  expect((await drainOutbox({ db, clock, createId, registry })).processed).toBe(
    1
  );
  expect(seen).toEqual([7]);
  await db.disconnect();
}

async function sendIsIdempotentById(): Promise<void> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileOutbox(db);
  const adapters = createHarnessAdapters({ seed: 1 });
  const seen: number[] = [];
  const registry = new OutboxConsumerRegistry();
  registry.register(
    defineOutboxConsumer({
      id: 'ping-notify',
      on: Ping,
      async handler(_ctx, payload) {
        seen.push(payload.n);
      },
    })
  );

  const ctx = {
    tx: db,
    env: {
      now: () => new Date(adapters.clock.now()),
      createId: () => adapters.createId(),
    },
  };
  await db.transaction(async (tx) => {
    const outbox = new Outbox({ ...ctx, tx });
    await outbox.send({
      id: 'ping:1',
      message: Ping({ n: 7 }),
    });
    await outbox.send({
      id: 'ping:1',
      message: Ping({ n: 99 }),
    });
  });

  const n1 = await drainOutbox({
    db,
    clock: adapters.clock,
    createId: adapters.createId,
    registry,
  });
  expect(n1.processed).toBe(1);
  expect(seen).toEqual([7]);
  const n2 = await drainOutbox({
    db,
    clock: adapters.clock,
    createId: adapters.createId,
    registry,
  });
  expect(n2.processed).toBe(0);
  expect(seen).toEqual([7]);
  await db.disconnect();
}

async function independentConsumerDeliveries(): Promise<void> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileOutbox(db);
  const adapters = createHarnessAdapters({ seed: 2 });
  const a: number[] = [];
  const b: number[] = [];
  const registry = new OutboxConsumerRegistry();
  registry.register(
    defineOutboxConsumer({
      id: 'a',
      on: Ping,
      async handler(_ctx, payload) {
        a.push(payload.n);
      },
    })
  );
  registry.register(
    defineOutboxConsumer({
      id: 'b',
      on: Ping,
      async handler(_ctx, payload) {
        b.push(payload.n);
      },
    })
  );

  await db.transaction(async (tx) => {
    await new Outbox({
      tx,
      env: {
        now: () => new Date(adapters.clock.now()),
        createId: () => adapters.createId(),
      },
    }).send({ id: 'ping:2', message: Ping({ n: 3 }) });
  });

  await drainOutbox({
    db,
    clock: adapters.clock,
    createId: adapters.createId,
    registry,
  });
  expect(a).toEqual([3]);
  expect(b).toEqual([3]);
  await db.disconnect();
}

function trackTransactions(db: SqlClient): {
  readonly client: SqlClient;
  readonly isInTx: () => boolean;
} {
  let inTx = false;
  return {
    isInTx: () => inTx,
    client: {
      connect: () => db.connect(),
      disconnect: () => db.disconnect(),
      query: (q) => db.query(q),
      run: (q) => db.run(q),
      prepare: (q) => db.prepare(q),
      transaction: async (fn) =>
        db.transaction(async (tx) => {
          inTx = true;
          try {
            return await fn(tx);
          } finally {
            inTx = false;
          }
        }),
    },
  };
}

async function prepareRunsOutsideTransaction(): Promise<void> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileOutbox(db);
  const adapters = createHarnessAdapters({ seed: 3 });
  const registry = new OutboxConsumerRegistry();
  const tracked = trackTransactions(db);
  const state: {
    prepareInTx: boolean | null;
    handlerInTx: boolean | null;
    receivedPrepared: string;
  } = { prepareInTx: null, handlerInTx: null, receivedPrepared: '' };
  registry.register(
    defineOutboxConsumer({
      id: 'prepared-io',
      on: Ping,
      async prepare(_ctx, payload) {
        state.prepareInTx = tracked.isInTx();
        return `fetched:${String(payload.n)}`;
      },
      async handler(_ctx, _payload, prepared) {
        state.handlerInTx = tracked.isInTx();
        state.receivedPrepared = prepared;
      },
    })
  );
  await db.transaction(async (tx) => {
    await new Outbox({
      tx,
      env: {
        now: () => new Date(adapters.clock.now()),
        createId: () => adapters.createId(),
      },
    }).send({ id: 'ping:prepare', message: Ping({ n: 42 }) });
  });
  const drained = await drainOutbox({
    db: tracked.client,
    clock: adapters.clock,
    createId: adapters.createId,
    registry,
  });
  expect(drained.processed).toBe(1);
  expect(state.prepareInTx).toBe(false);
  expect(state.handlerInTx).toBe(true);
  expect(state.receivedPrepared).toBe('fetched:42');
  await db.disconnect();
}

async function replaceSwapsExistingConsumer(): Promise<void> {
  const Other = ns('other', isPing);
  const registry = new OutboxConsumerRegistry();
  const first = defineOutboxConsumer({
    id: 'replaceable',
    on: Ping,
    handler: async () => undefined,
  });
  const next = defineOutboxConsumer({
    id: 'replaceable',
    on: Ping,
    erases: ['sample_rows'],
    handler: async () => ({ notifyUserIds: ['u-1'] }),
  });
  registry.register(first);
  registry.replace(next);
  const stored = registry.get('replaceable');
  expect(stored).toBeDefined();
  if (stored === undefined) return;
  expect(stored.erases).toEqual(['sample_rows']);
  expect(registry.consumersForType(Ping.type)).toEqual([stored]);
  expect(registry.all()).toEqual([stored]);
  const adapters = createHarnessAdapters({ seed: 1, startMs: 0 });
  expect(
    await stored.handler(
      {
        tx: {
          query: async () => [],
          run: async () => ({ changes: 0, lastInsertRowid: 0 }),
        },
        clock: adapters.clock,
        createId: adapters.createId,
      },
      { n: 1 }
    )
  ).toEqual({ notifyUserIds: ['u-1'] });
  expect(() =>
    registry.replace(
      defineOutboxConsumer({
        id: 'missing',
        on: Ping,
        handler: async () => undefined,
      })
    )
  ).toThrow('cannot replace unregistered outbox consumer id: missing');
  expect(() =>
    registry.replace(
      defineOutboxConsumer({
        id: 'replaceable',
        on: Other,
        handler: async () => undefined,
      })
    )
  ).toThrow(`must handle ${Ping.type}`);
}

describe('outbox', () => {
  // regression: outbox-event-availability-ignored
  test(
    'a future event cannot be delivered before its availability time',
    futureEventWaitsForAvailability
  );
  test(
    'send is idempotent by id; drain runs consumer once',
    sendIsIdempotentById
  );
  test(
    'two consumers get independent deliveries',
    independentConsumerDeliveries
  );
  test(
    'prepare runs outside the delivery transaction while handler runs inside it',
    prepareRunsOutsideTransaction
  );
  test(
    'replace swaps an existing consumer in get, consumersForType, and all',
    replaceSwapsExistingConsumer
  );
});
