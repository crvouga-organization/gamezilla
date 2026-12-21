import { expect, test } from 'bun:test';
import { runScheduledOutboxRound } from '@libs/app-root-server-ts/scheduled-outbox-round';
import { createServerHosts } from '@libs/app-root-server-ts/server-hosts';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createServiceRecorder } from '@pkgs/observability-root-shared-ts/experience-metrics';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { OUTBOX_RECONCILIATION_WINDOW_MS } from '@pkgs/outbox-shared-ts/ensure-deliveries';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import {
  defineRecurringOutboxConsumer,
  ensureRecurringOutboxEvents,
  isOutboxRecurringSlot,
} from '@pkgs/outbox-shared-ts/recurring';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { raw, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { reconcileSyncEnginePostgres } from '@pkgs/sync-engine-shared-ts/reconcile-sync-engine-postgres';

const Ping = createMessageNamespace('outbox', 'scheduled-round')(
  'ping',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

function pingRegistry(seen: string[]): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'work',
    on: Ping,
    handler: async (_ctx, event) => {
      seen.push(`ping-${event.n}`);
    },
  });
  return registry;
}

function countedService(counted: string[]) {
  return createServiceRecorder((_value, dimensions) => {
    counted.push(
      `${dimensions['app.service.target']}:${dimensions['app.outcome']}`
    );
    return true;
  });
}

async function openScheduledOutbox() {
  const seen: string[] = [];
  let now = Date.parse('2026-11-29T12:00:00.000Z');
  const clock = { now: () => now };
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 17,
    now: () => new Date(now),
  });
  await db.connect();
  await reconcileOutboxPostgres(db, {
    dbScope: db.dbScope,
    alreadyInTransaction: false,
  });
  await reconcileSyncEnginePostgres(db, {
    dbScope: db.dbScope,
    alreadyInTransaction: false,
  });
  const counted: string[] = [];
  const registry = pingRegistry(seen);
  let nextId = 0;
  const createId = () => `generated-${++nextId}`;
  const env = { now: () => new Date(now), createId };
  return {
    db,
    seen,
    counted,
    env,
    advance: (ms: number) => {
      now += ms;
    },
    send: (tx: SqlTx, id: string, n: number) =>
      new Outbox({ tx, env }).send({ id, message: Ping({ n }) }),
    async sendUnsubscribed(id: string, n: number, createdAt: number) {
      const iso = new Date(createdAt).toISOString();
      await db.run(sql`INSERT INTO outbox_events
        (id, type, payload, available_at, causation_id, created_at, updated_at, deleted_at)
        VALUES (${id}, ${Ping.type}, ${JSON.stringify({ n })}, ${iso}, ${null}, ${iso}, ${iso}, ${null})`);
    },
    round: (
      client: SqlClient = db,
      shouldYield?: () => boolean,
      paused?: (ms: number) => Promise<void>
    ) =>
      runScheduledOutboxRound({
        db: client,
        ...(shouldYield ? { shouldYield } : {}),
        clock,
        createId,
        consumerRegistry: registry,
        objectStore: new ObjectStoreImplInMemory(),
        pubsub: null,
        service: countedService(counted),
        pause: async (ms) => {
          now += ms;
          await paused?.(ms);
        },
      }),
  };
}

const isWrite = (query: Sql<unknown>) =>
  /^\s*(INSERT|UPDATE|DELETE)\b/i.test(query.text);
const readsEvents = (
  query: Sql<unknown>
): query is Sql<Record<string, unknown>> =>
  /^\s*SELECT\b/i.test(query.text) && query.text.includes('outbox_events');

function withConcurrentAppends(
  db: SqlClient,
  append: (tx: SqlTx, n: number) => Promise<void>
) {
  let appends = 0;
  let aborts = 0;
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (query) => db.query(query),
    run: (query) => db.run(query),
    prepare: (query) => db.prepare(query),
    transaction: (fn) =>
      db.transaction(async (tx) => {
        const reads: Sql<Record<string, unknown>>[] = [];
        let wrote = false;
        const result = await fn({
          ...tx,
          query: (query) => {
            if (isWrite(query)) wrote = true;
            if (readsEvents(query)) reads.push(query);
            return tx.query(query);
          },
          run: (query) => {
            if (isWrite(query)) wrote = true;
            if (readsEvents(query)) reads.push(query);
            return tx.run(query);
          },
        });
        if (!wrote || reads.length === 0) return result;
        const before = await Promise.all(reads.map((read) => tx.query(read)));
        await tx.run(raw('SAVEPOINT concurrent_append'));
        await append(tx, ++appends);
        const after = await Promise.all(reads.map((read) => tx.query(read)));
        await tx.run(raw('ROLLBACK TO SAVEPOINT concurrent_append'));
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          aborts += 1;
          throw Object.assign(
            new Error(
              'could not serialize access due to read/write dependencies among transactions'
            ),
            { code: '40001' }
          );
        }
        return result;
      }),
  };
  return { client, aborts: () => aborts };
}

// regression: outbox-scheduled-round-scans-event-history
test('an event appended during a scheduled round does not fail the round', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    await h.send(h.db, 'saved', 1);
    const raced = withConcurrentAppends(h.db, (tx, n) =>
      h.send(tx, `concurrent-${n}`, 100 + n)
    );
    await h.round(raced.client);
    expect(raced.aborts()).toBe(0);
    expect(h.seen).toEqual(['ping-1']);
  } finally {
    await h.db.disconnect();
  }
});

// regression: outbox-scheduled-round-capped-at-six
test('a burst larger than one batch is delivered in the same round, once each and in order', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    for (let index = 0; index < 15; index++) {
      await h.send(h.db, 'burst-' + String(index), index);
      h.advance(1);
    }
    expect(await h.round()).toBe(15);
    expect(await h.round()).toBe(0);
    expect(h.seen).toEqual(
      Array.from({ length: 15 }, (_, index) => 'ping-' + String(index))
    );
  } finally {
    await h.db.disconnect();
  }
});

test('a round stops taking work before the next minute and leaves the rest for the next round', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    for (let index = 0; index < 10; index++) {
      await h.send(h.db, 'slow-' + String(index), index);
      h.advance(1);
    }
    const tenSecondsEach = () => {
      h.advance(10_000);
      return false;
    };
    const first = await h.round(h.db, tenSecondsEach);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(10);
    expect(await h.round()).toBe(10 - first);
    expect(h.seen).toEqual(
      Array.from({ length: 10 }, (_, index) => 'ping-' + String(index))
    );
  } finally {
    await h.db.disconnect();
  }
});

// regression: outbox-scheduled-round-looked-once-a-minute
test('work queued after a round starts is delivered by that round, well within a minute', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    const startedMs = h.env.now().getTime();
    const waits: number[] = [];
    let queued = 0;
    const delivered = await h.round(h.db, undefined, async (ms) => {
      waits.push(ms);
      await h.send(h.db, 'late-' + String(queued), queued);
      queued += 1;
    });
    expect(delivered).toBe(queued);
    expect(queued).toBeGreaterThan(0);
    expect(h.seen).toHaveLength(queued);
    expect(h.env.now().getTime() - startedMs).toBeLessThan(40_000);
    expect(Math.max(...waits)).toBeLessThanOrEqual(15_000);
    expect(h.env.now().getTime() - startedMs).toBeGreaterThanOrEqual(30_000);
  } finally {
    await h.db.disconnect();
  }
});

test('a scheduled round reconciles only events inside the recent window', async () => {
  const h = await openScheduledOutbox();
  try {
    const now = h.env.now().getTime();
    await h.sendUnsubscribed(
      'history',
      1,
      now - OUTBOX_RECONCILIATION_WINDOW_MS - 1
    );
    await h.sendUnsubscribed('recent', 2, now - 60_000);
    await h.round();
    expect(h.seen).toEqual(['ping-2']);
    const deliveries = await h.db.query(
      sql<{ event_id: string }>`SELECT event_id FROM outbox_deliveries`
    );
    expect(deliveries.map((row) => row.event_id)).toEqual(['recent']);
  } finally {
    await h.db.disconnect();
  }
});

test('a scheduled round subscribes its consumers so later events get deliveries as they are written', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    await h.db.transaction((tx) => h.send(tx, 'written', 3));
    const deliveries = await h.db.query(
      sql<{
        event_id: string;
        consumer_id: string;
      }>`SELECT event_id, consumer_id FROM outbox_deliveries`
    );
    expect(deliveries).toEqual([{ event_id: 'written', consumer_id: 'work' }]);
    h.advance(1);
    await h.round();
    expect(h.seen).toEqual(['ping-3']);
  } finally {
    await h.db.disconnect();
  }
});

test('a scheduled round checks each settled confirmed change once', async () => {
  const h = await openScheduledOutbox();
  try {
    const confirm = async (mutation: string, seq: number, logged: number) => {
      const at = h.env.now().toISOString();
      await h.db.run(sql`
        INSERT INTO sync_engine_mutations_applied (id, mutation_id, client_id, seq, status, created_at, updated_at, deleted_at)
        VALUES (${`applied:${mutation}`}, ${mutation}, ${'phone'}, ${seq}, ${'applied'}, ${at}, ${at}, ${null})
      `);
      for (let n = 0; n < logged; n++)
        await h.db.run(sql`
          INSERT INTO sync_engine_observability_events (id, event_name, user_id, mutation_id, created_at, updated_at, deleted_at)
          VALUES (${`${mutation}-${n}`}, ${'app.mutation.persisted'}, ${'alice'}, ${mutation}, ${at}, ${at}, ${null})
        `);
    };
    await confirm('kept', 1, 1);
    h.advance(1_000);
    await confirm('lost', 2, 0);
    h.advance(6 * 60_000);
    await h.round();
    h.advance(60_000);
    await h.round();
    expect(h.counted.filter((c) => c.startsWith('change-kept'))).toEqual([
      'change-kept-exactly:good',
      'change-kept-exactly:bad',
    ]);
  } finally {
    await h.db.disconnect();
  }
});

const Tick = createMessageNamespace('outbox', 'scheduled-round')(
  'tick',
  isOutboxRecurringSlot
);

test('a recurring consumer runs once in each of its periods, however often rounds run', async () => {
  const h = await openScheduledOutbox();
  try {
    const slots: number[] = [];
    const registry = new OutboxConsumerRegistry();
    registry.register(
      defineRecurringOutboxConsumer({
        id: 'tick',
        on: Tick,
        everyMs: 10 * 60_000,
        handler: async (_ctx, slot) => {
          slots.push(slot.slotMs);
        },
      })
    );
    const round = () =>
      runScheduledOutboxRound({
        db: h.db,
        clock: { now: () => h.env.now().getTime() },
        createId: h.env.createId,
        consumerRegistry: registry,
        objectStore: new ObjectStoreImplInMemory(),
        pubsub: null,
        pause: async () => {},
      });
    const start = h.env.now().getTime();
    await round();
    h.advance(60_000);
    await round();
    await ensureRecurringOutboxEvents(h.db, {
      clock: { now: () => h.env.now().getTime() },
      registry,
    });
    await round();
    h.advance(10 * 60_000);
    await round();
    expect(slots).toEqual([start, start + 10 * 60_000]);
  } finally {
    await h.db.disconnect();
  }
});

test('a busy round releases unstarted deliveries for the next round in order', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    for (let index = 0; index < 4; index++) {
      await h.send(h.db, 'busy-' + String(index), index);
      h.advance(1);
    }
    expect(await h.round(h.db, () => h.seen.length >= 2)).toBe(2);
    expect(await h.round()).toBe(2);
    expect(h.seen).toEqual(['ping-0', 'ping-1', 'ping-2', 'ping-3']);
  } finally {
    await h.db.disconnect();
  }
});

test('an idle scheduled round runs receipt reconciliation and operation maintenance once per round instead of on every sweep', async () => {
  const h = await openScheduledOutbox();
  try {
    const queries: string[] = [];
    const tracked: SqlClient = {
      connect: () => h.db.connect(),
      disconnect: () => h.db.disconnect(),
      query: (query) => {
        queries.push(query.sql);
        return h.db.query(query);
      },
      run: (query) => h.db.run(query),
      prepare: (query) => h.db.prepare(query),
      transaction: (fn, mode) => h.db.transaction(fn, mode),
    };
    const maintenanceFlags: (boolean | undefined)[] = [];
    const hosts = createServerHosts();
    hosts.operations.install({
      runDue: async (_db, _objects, options) => {
        maintenanceFlags.push(options?.maintenance);
        return 0;
      },
      runWithinBudget: async () => undefined,
    });
    hosts.externalEvents.install({ drain: async () => 0 });
    await runScheduledOutboxRound({
      db: tracked,
      hosts,
      clock: { now: () => h.env.now().getTime() },
      createId: h.env.createId,
      consumerRegistry: pingRegistry(h.seen),
      objectStore: new ObjectStoreImplInMemory(),
      pubsub: null,
      pause: async (ms) => {
        h.advance(ms);
      },
    });
    const receiptScans = queries.filter((q) =>
      q.includes('sync_engine_receipt_checks')
    );
    expect(receiptScans).toHaveLength(1);
    expect(maintenanceFlags).toEqual([true, false, false]);
  } finally {
    await h.db.disconnect();
  }
});

const BackgroundBacklog = createMessageNamespace('outbox', 'scheduled-round')(
  'background-backlog',
  (value): value is { n: number; spawnForeground?: boolean } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

function prioritizedBacklogRegistry(order: string[]): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'telemetry:slow-export:v1',
    delivery: 'background',
    on: BackgroundBacklog,
    handler: async (ctx, event) => {
      order.push(`bg-${event.n}`);
      if (event.spawnForeground === true) {
        await new Outbox({
          tx: ctx.tx,
          env: {
            now: () => new Date(ctx.clock.now()),
            createId: ctx.createId,
          },
        }).send({ id: `child-from-bg-${event.n}`, message: Ping({ n: 99 }) });
      }
    },
  });
  registry.register({
    id: 'foreground-work',
    on: Ping,
    handler: async (_ctx, event) => {
      order.push(`fg-${event.n}`);
    },
  });
  return registry;
}

test('a scheduled round delivers foreground changes ahead of older background backlog and drains foreground children immediately', async () => {
  const h = await openScheduledOutbox();
  try {
    const order: string[] = [];
    const registry = prioritizedBacklogRegistry(order);
    const sendBg = (id: string, n: number, spawnForeground?: boolean) =>
      new Outbox({ tx: h.db, env: h.env }).send({
        id,
        message: BackgroundBacklog({
          n,
          ...(spawnForeground === undefined ? {} : { spawnForeground }),
        }),
      });
    await sendBg('bg-1', 1, true);
    h.advance(10);
    await sendBg('bg-2', 2);
    h.advance(10);
    await sendBg('bg-3', 3);
    h.advance(10);
    await h.send(h.db, 'fg-newer', 1);

    let yieldedAfterFirstBackground = false;
    const processed = await runScheduledOutboxRound({
      db: h.db,
      clock: { now: () => h.env.now().getTime() },
      createId: h.env.createId,
      consumerRegistry: registry,
      objectStore: new ObjectStoreImplInMemory(),
      pubsub: null,
      limit: 2,
      shouldYield: () => {
        if (order.includes('bg-1')) yieldedAfterFirstBackground = true;
        return yieldedAfterFirstBackground;
      },
      pause: async () => {},
    });
    expect(processed).toBe(3);
    expect(order).toEqual(['fg-1', 'bg-1', 'fg-99']);
  } finally {
    await h.db.disconnect();
  }
});
