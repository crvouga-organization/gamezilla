import { afterEach, expect, test } from 'bun:test';
import {
  drainAndNotifyOutbox,
  requestOutboxRegistry,
} from '@libs/app-root-server-ts/outbox-drain';
import { registerTelemetryConsumers } from '@libs/app-root-server-ts/telemetry-consumers';
import { metrics } from '@opentelemetry/api';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { defineEvent } from '@pkgs/observability-root-shared-ts/event-contract';
import { createEventOutbox } from '@pkgs/observability-root-shared-ts/event-outbox';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import {
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import {
  defineRecurringOutboxConsumer,
  ensureRecurringOutboxEvents,
  isOutboxRecurringSlot,
} from '@pkgs/outbox-shared-ts/recurring';
import { retryingConflicts } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { recordingMeterProvider } from './recording-meter';

afterEach(() => metrics.disable());

const Moved = createMessageNamespace('delivery', 'held-back')(
  'moved',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

const SERVER_MS = Date.parse('2026-11-30T09:04:00.000Z');

async function openMeasuredOutbox() {
  const outcomes: string[] = [];
  metrics.setGlobalMeterProvider(
    recordingMeterProvider((instrument, attrs) => {
      const target = attrs['app.sync.target'];
      if (instrument === 'sync.work.target' && target?.startsWith('delivery-'))
        outcomes.push(`${target}:${attrs['app.outcome']}`);
    })
  );
  let nowMs = SERVER_MS;
  const clock = { now: () => nowMs };
  const stop = installSyncPerformance(clock.now, { cohort: () => 'server' });
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileOutbox(db);
  let nextId = 0;
  const createId = () => `generated-${++nextId}`;
  const registry = new OutboxConsumerRegistry();
  return {
    db,
    clock,
    advance: (ms: number) => {
      nowMs += ms;
    },
    createId,
    registry,
    outcomes,
    drain: (client: SqlClient = db) =>
      drainAndNotifyOutbox({
        db: client,
        clock,
        createId,
        consumerRegistry: registry,
        pubsub: null,
        objectStore: new ObjectStoreImplInMemory(),
      }),
    close: async () => {
      stop();
      await db.disconnect();
    },
  };
}

function trackingTransactions(db: SqlClient) {
  let open = 0;
  let total = 0;
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (query) => db.query(query),
    run: (query) => db.run(query),
    prepare: (query) => db.prepare(query),
    transaction: async (run, mode) => {
      open += 1;
      total += 1;
      try {
        return await db.transaction(run, mode);
      } finally {
        open -= 1;
      }
    },
  };
  return { client, open: () => open, total: () => total };
}

function conflictingOnce(db: SqlClient, armed: () => boolean): SqlClient {
  return retryingConflicts(
    {
      connect: () => db.connect(),
      disconnect: () => db.disconnect(),
      query: (query) => db.query(query),
      run: (query) => db.run(query),
      prepare: (query) => db.prepare(query),
      transaction: (run, mode) =>
        db.transaction(async (tx) => {
          const result = await run(tx);
          if (armed())
            throw Object.assign(new Error('could not serialize access'), {
              code: '40001',
            });
          return result;
        }, mode),
    },
    { wait: async () => undefined, random: () => 0 }
  );
}

// regression: outbox-conflict-retry-counted-as-held-back-change
test('a change whose commit is retried after a conflict is counted once', async () => {
  const h = await openMeasuredOutbox();
  try {
    let conflicts = 0;
    let handled = false;
    h.registry.register({
      id: 'pass-on',
      on: Moved,
      handler: async () => {
        handled = true;
      },
    });
    await new Outbox({
      tx: h.db,
      env: { now: () => new Date(SERVER_MS), createId: h.createId },
    }).send({ id: 'move-1', message: Moved({ n: 1 }) });
    const client = conflictingOnce(h.db, () => {
      if (!handled || conflicts > 0) return false;
      conflicts += 1;
      return true;
    });
    expect(await h.drain(client)).toBe(1);
    expect(conflicts).toBe(1);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual(['delivery-fast:good', 'delivery-tail:good']);
});

// regression: outbox-space-founding-counted-as-held-back-change
test('a change nobody else waits on leaves with its request and is not held back', async () => {
  const h = await openMeasuredOutbox();
  try {
    let handled = 0;
    h.registry.register({
      id: 'found',
      delivery: 'unshared',
      on: Moved,
      handler: async () => {
        handled += 1;
      },
    });
    await new Outbox({
      tx: h.db,
      env: { now: () => new Date(SERVER_MS - 700), createId: h.createId },
    }).send({ id: 'founded-1', message: Moved({ n: 1 }) });
    expect(
      requestOutboxRegistry(h.registry)
        .all()
        .map((consumer) => consumer.id)
    ).toEqual(['found']);
    expect(await h.drain()).toBe(1);
    expect(handled).toBe(1);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual([]);
});

// regression: outbox-telemetry-export-held-inside-delivery-transaction
test('a telemetry export runs outside a transaction and is not a change passed on to people', async () => {
  const h = await openMeasuredOutbox();
  try {
    const tracked = trackingTransactions(h.db);
    const openDuringExport: number[] = [];
    let transactionsAtExport = 0;
    const contract = defineEvent({
      name: 'example.work.completed',
      version: 1,
      owner: 'example',
      description: 'Work completed.',
      delivery: 'reliable',
      attributes: {},
    });
    const outbox = createEventOutbox(contract);
    registerTelemetryConsumers(
      {
        outboxConsumers: h.registry,
        telemetryEvents: [{ contract, outbox }],
      },
      {
        deliverBusinessEvent: async () => {
          openDuringExport.push(tracked.open());
          transactionsAtExport = tracked.total();
        },
      }
    );
    await outbox.enqueue(
      {
        tx: h.db,
        env: { now: () => new Date(SERVER_MS - 45_000), createId: h.createId },
      },
      {
        attributes: {},
        envelope: { id: 'event-1', occurredAtMs: SERVER_MS - 45_000 },
      }
    );
    expect(
      h.registry.get('telemetry:example.work.completed:v1')?.writesNothing
    ).toBe(true);
    expect(await h.drain(tracked.client)).toBe(1);
    expect(openDuringExport).toEqual([0]);
    expect(tracked.total()).toBe(transactionsAtExport);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual([]);
});

// regression: outbox-recurring-slot-counted-as-held-back-change
test('a scheduled slot picked up after its start is not a change held back', async () => {
  const h = await openMeasuredOutbox();
  try {
    let runs = 0;
    h.registry.register(
      defineRecurringOutboxConsumer({
        id: 'sweep',
        on: createMessageNamespace('delivery', 'held-back')(
          'sweep-due',
          isOutboxRecurringSlot
        ),
        everyMs: 5 * 60_000,
        handler: async () => {
          runs += 1;
        },
      })
    );
    await ensureRecurringOutboxEvents(h.db, h);
    expect(await h.drain()).toBe(1);
    expect(runs).toBe(1);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual([]);
});

const Settled = createMessageNamespace('delivery', 'held-back')(
  'settled',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

const Backlog = createMessageNamespace('delivery', 'held-back')(
  'backlog',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

function registerScheduledWithForegroundChild(
  registry: OutboxConsumerRegistry,
  state: {
    readonly order: string[];
    readonly isClosed: () => boolean;
    readonly onYield: () => void;
  }
): void {
  registry.register({
    id: 'background-settle',
    delivery: 'background',
    on: Settled,
    handler: async (ctx, payload) => {
      state.order.push(`settle:${payload.n}`);
      state.onYield();
      await new Outbox({
        tx: ctx.tx,
        env: { now: () => new Date(ctx.clock.now()), createId: ctx.createId },
      }).send({ id: 'child-move', message: Moved({ n: payload.n }) });
    },
  });
  registry.register({
    id: 'background-backlog',
    delivery: 'background',
    on: Backlog,
    handler: async (_ctx, payload) => {
      state.order.push(`backlog:${payload.n}`);
    },
  });
  registry.register({
    id: 'pass-on',
    on: Moved,
    handler: async (_ctx, payload) => {
      expect(state.isClosed()).toBe(false);
      state.order.push(`pass-on:${payload.n}`);
    },
  });
}

test('a scheduled consumer delivers its foreground child ahead of backlog, yield budget, and connection reset', async () => {
  const h = await openMeasuredOutbox();
  const order: string[] = [];
  let closed = false;
  let yielded = false;
  try {
    registerScheduledWithForegroundChild(h.registry, {
      order,
      isClosed: () => closed,
      onYield: () => {
        yielded = true;
      },
    });
    await new Outbox({
      tx: h.db,
      env: { now: () => new Date(SERVER_MS - 2_000), createId: h.createId },
    }).send({ id: 'settle-1', message: Settled({ n: 1 }) });
    await new Outbox({
      tx: h.db,
      env: { now: () => new Date(SERVER_MS - 1_000), createId: h.createId },
    }).send({ id: 'backlog-1', message: Backlog({ n: 1 }) });
    const processed = await drainAndNotifyOutbox({
      db: h.db,
      clock: h.clock,
      createId: h.createId,
      consumerRegistry: h.registry,
      pubsub: null,
      objectStore: new ObjectStoreImplInMemory(),
      limit: 1,
      shouldYield: () => yielded,
      afterBatch: async () => {
        closed = true;
      },
    });
    expect(processed).toBe(2);
    expect(order).toEqual(['settle:1', 'pass-on:1']);
    expect(closed).toBe(true);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual(['delivery-fast:good', 'delivery-tail:good']);
});

function registerSlowAfterCommitParent(registry: OutboxConsumerRegistry) {
  let releaseAfterCommit: (() => void) | undefined;
  let afterCommitFinished = false;
  let childDeliveredFirst = false;
  registry.register({
    id: 'parent',
    on: Settled,
    handler: async (ctx, payload) => {
      await new Outbox({
        tx: ctx.tx,
        env: { now: () => new Date(ctx.clock.now()), createId: ctx.createId },
      }).send({ id: 'chained-move', message: Moved({ n: payload.n }) });
      return {
        afterCommit: async () => {
          await new Promise<void>((resolve) => {
            releaseAfterCommit = resolve;
          });
          afterCommitFinished = true;
        },
      };
    },
  });
  registry.register({
    id: 'child',
    on: Moved,
    handler: async () => {
      childDeliveredFirst = !afterCommitFinished;
      releaseAfterCommit?.();
    },
  });
  return {
    afterCommitFinished: () => afterCommitFinished,
    childDeliveredFirst: () => childDeliveredFirst,
  };
}

test('a slow afterCommit observer does not hold back a chained foreground delivery', async () => {
  const h = await openMeasuredOutbox();
  try {
    const probe = registerSlowAfterCommitParent(h.registry);
    await new Outbox({
      tx: h.db,
      env: { now: () => new Date(SERVER_MS), createId: h.createId },
    }).send({ id: 'parent-1', message: Settled({ n: 1 }) });
    const processed = await drainAndNotifyOutbox({
      db: h.db,
      clock: h.clock,
      createId: h.createId,
      consumerRegistry: h.registry,
      eventIds: ['parent-1'],
      pubsub: null,
      objectStore: new ObjectStoreImplInMemory(),
    });
    expect(processed).toBe(2);
    expect(probe.childDeliveredFirst()).toBe(true);
    expect(probe.afterCommitFinished()).toBe(true);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual([
    'delivery-fast:good',
    'delivery-tail:good',
    'delivery-fast:good',
    'delivery-tail:good',
  ]);
});

test('a pass-on change that fails and retries is counted as held back once', async () => {
  const h = await openMeasuredOutbox();
  try {
    let calls = 0;
    h.registry.register(
      defineOutboxPassOn({
        id: 'room-pass-on',
        on: Moved,
        retryPolicy: { maxAttempts: 5, backoffMs: [1_000, 5_000] },
        passOn: async () => {
          calls += 1;
          if (calls <= 2) throw new Error('internal error; reference = test');
        },
      })
    );
    await new Outbox({
      tx: h.db,
      env: { now: () => new Date(h.clock.now()), createId: h.createId },
    }).send({ id: 'move-retry-1', message: Moved({ n: 1 }) });
    expect(await h.drain()).toBe(0);
    h.advance(1_200);
    expect(await h.drain()).toBe(0);
    h.advance(8_000);
    expect(await h.drain()).toBe(1);
    expect(calls).toBe(3);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual(['delivery-fast:bad', 'delivery-tail:bad']);
});

test('a transactional change that fails once and succeeds on retry is still counted bad once', async () => {
  const h = await openMeasuredOutbox();
  try {
    let calls = 0;
    h.registry.register({
      id: 'tx-consumer',
      on: Moved,
      retryPolicy: { maxAttempts: 5, backoffMs: [1_000] },
      handler: async () => {
        calls += 1;
        if (calls === 1) throw new Error('transient room outage');
      },
    });
    await new Outbox({
      tx: h.db,
      env: { now: () => new Date(h.clock.now()), createId: h.createId },
    }).send({ id: 'move-retry-2', message: Moved({ n: 1 }) });
    expect(await h.drain()).toBe(0);
    h.advance(1_000);
    expect(await h.drain()).toBe(1);
    expect(calls).toBe(2);
  } finally {
    await h.close();
  }
  expect(h.outcomes).toEqual(['delivery-fast:bad', 'delivery-tail:bad']);
});
