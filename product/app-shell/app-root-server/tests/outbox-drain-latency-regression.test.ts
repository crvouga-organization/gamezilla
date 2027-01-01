import { expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { withOutboxCausation } from '@platform/outbox-shared/causation';
import {
  defineOutboxConsumer,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import {
  attachPipelinedCommit,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';

const Ping = createMessageNamespace('outbox-latency', 'test')(
  'ping',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

async function yieldMicrotasks(steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await Promise.resolve();
  }
}

function wrapTracker(inner: SqlClient) {
  let transactions = 0;
  let statements = 0;
  let inFlight = 0;
  let waves = 0;
  const waveOf: Array<{ readonly sql: string; readonly wave: number }> = [];
  const track = async <T>(text: string, work: () => Promise<T>): Promise<T> => {
    statements += 1;
    if (inFlight === 0) waves += 1;
    const currentWave = waves;
    inFlight += 1;
    waveOf.push({ sql: text.trim(), wave: currentWave });
    await yieldMicrotasks(2);
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  const wrapLeaf = (client: SqlClient): SqlClient => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => client.prepare(q),
    query: (q) => track(q.sql, () => client.query(q)),
    run: (q) => track(q.sql, () => client.run(q)),
    transaction: (fn, mode) => client.transaction(fn, mode),
  });
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => track(q.sql, () => inner.query(q)),
    run: (q) => track(q.sql, () => inner.run(q)),
    transaction: (fn, mode) => {
      transactions += 1;
      return inner.transaction((tx) => fn(wrapLeaf(tx)), mode);
    },
  };
  return {
    db,
    waveOf,
    transactions: () => transactions,
    statements: () => statements,
    reset: () => {
      transactions = 0;
      statements = 0;
      waves = 0;
      waveOf.length = 0;
    },
  };
}

test('drainOutbox executes zero transactions and zero statements when no foreground consumers match', async () => {
  const raw = SqlClientImplBunSqlite.open(':memory:');
  await raw.connect();
  try {
    await reconcileOutbox(raw);
    const tracker = wrapTracker(raw);
    const result = await drainOutbox({
      db: tracker.db,
      clock: { now: () => Date.UTC(2026, 11, 9) },
      createId: () => 'id-1',
      registry: new OutboxConsumerRegistry(),
      eventIds: ['evt-telemetry-only'],
    });
    expect(result.processed).toBe(0);
    expect(tracker.transactions()).toBe(0);
    expect(tracker.statements()).toBe(0);
  } finally {
    await raw.disconnect();
  }
});

function assertPipelinedDeliveryWaves(
  waveOf: readonly { readonly sql: string; readonly wave: number }[]
) {
  const lockEntry = waveOf.find((entry) =>
    entry.sql.includes('UPDATE outbox_deliveries SET updated_at = updated_at')
  );
  const loadEntry = waveOf.find(
    (entry) =>
      !entry.sql.includes('SET claimed_until') &&
      entry.sql.includes('FROM outbox_events') &&
      entry.sql.includes('payload')
  );
  const leaseEntry = waveOf.find(
    (entry) =>
      entry.sql.includes('SET claimed_until') &&
      entry.sql.includes('FROM outbox_events') &&
      entry.sql.includes('payload')
  );
  const savepointEntry = waveOf.find((entry) =>
    entry.sql.includes('SAVEPOINT outbox_delivery')
  );
  const handlerEntry = waveOf.find((entry) =>
    entry.sql.includes('SELECT 1 AS handler_read')
  );
  expect(leaseEntry).toBeDefined();
  expect(lockEntry).toBeDefined();
  expect(loadEntry).toBeUndefined();
  expect(savepointEntry).toBeUndefined();
  expect(handlerEntry).toBeDefined();
}

test('drainOutbox skips opening a materialize transaction when no deliveries are missing and pipelines claim lock with event load', async () => {
  const raw = SqlClientImplBunSqlite.open(':memory:');
  await raw.connect();
  try {
    await reconcileOutbox(raw);
    const clock = { now: () => Date.UTC(2026, 11, 9) };
    let seq = 0;
    const createId = () => `id-${++seq}`;
    const registry = new OutboxConsumerRegistry();
    registry.register({
      id: 'worker',
      on: Ping,
      handler: async (ctx) => {
        await ctx.tx.query(
          sql<{ handler_read: number }>`SELECT 1 AS handler_read`
        );
      },
    });
    const outbox = new Outbox({
      tx: raw,
      env: { now: () => new Date(clock.now()), createId },
    });
    await outbox.send({ id: 'evt-1', message: Ping({ n: 1 }) });

    const tracker = wrapTracker(raw);
    const first = await drainOutbox({
      db: tracker.db,
      clock,
      createId,
      registry,
      eventIds: ['evt-1'],
    });
    expect(first.processed).toBe(1);
    assertPipelinedDeliveryWaves(tracker.waveOf);

    tracker.reset();
    const second = await drainOutbox({
      db: tracker.db,
      clock,
      createId,
      registry,
      eventIds: ['evt-1'],
    });
    expect(second.processed).toBe(0);
    expect(tracker.transactions()).toBe(0);
  } finally {
    await raw.disconnect();
  }
});

async function announcedWithItsDelivery(
  registry: OutboxConsumerRegistry,
  clock: { readonly now: () => number }
) {
  const raw = SqlClientImplBunSqlite.open(':memory:');
  await raw.connect();
  await reconcileOutbox(raw);
  let seq = 0;
  const createId = () => `id-${++seq}`;
  await raw.transaction((tx) =>
    new Outbox({
      tx: withOutboxCausation(tx, 'save-1', registry),
      env: { now: () => new Date(clock.now()), createId },
    }).send({ id: 'evt-1', message: Ping({ n: 1 }) })
  );
  return { raw, createId };
}

// regression: outbox-delivery-waits-on-reads-it-could-share
test('a delivery written with its event is claimed, and its event read, without waiting twice', async () => {
  const clock = { now: () => Date.UTC(2026, 11, 9) };
  const handled: number[] = [];
  const registry = new OutboxConsumerRegistry();
  registry.register(
    defineOutboxConsumer({
      id: 'room',
      on: Ping,
      prepare: async (_ctx, ping) => {
        handled.push(ping.n);
      },
      handler: async () => undefined,
    })
  );
  const { raw, createId } = await announcedWithItsDelivery(registry, clock);
  try {
    const tracker = wrapTracker(raw);
    const result = await drainOutbox({
      db: tracker.db,
      clock,
      createId,
      registry,
      eventIds: ['evt-1'],
    });
    expect(result.processed).toBe(1);
    expect(handled).toEqual([1]);
    const check = tracker.waveOf.find((entry) =>
      entry.sql.startsWith('WITH raw_expected AS')
    );
    const claim = tracker.waveOf.find((entry) =>
      entry.sql.startsWith('UPDATE outbox_deliveries\n       SET claimed_until')
    );
    expect(check).toBeDefined();
    expect(claim?.wave).toBe(check?.wave);
    expect(
      tracker.waveOf.filter((entry) =>
        entry.sql.startsWith('SELECT id, type, payload')
      )
    ).toEqual([]);
  } finally {
    await raw.disconnect();
  }
});

test('a claim is let go when the check for missing deliveries fails', async () => {
  const clock = { now: () => Date.UTC(2026, 11, 9) };
  const registry = new OutboxConsumerRegistry();
  registry.register({ id: 'worker', on: Ping, handler: async () => undefined });
  const { raw, createId } = await announcedWithItsDelivery(registry, clock);
  try {
    const db: SqlClient = {
      connect: () => raw.connect(),
      disconnect: () => raw.disconnect(),
      prepare: (q) => raw.prepare(q),
      query: (q) =>
        q.sql.trim().startsWith('WITH raw_expected AS')
          ? Promise.reject(new Error('check failed'))
          : raw.query(q),
      run: (q) => raw.run(q),
      transaction: (fn, mode) => raw.transaction(fn, mode),
    };
    await expect(
      drainOutbox({ db, clock, createId, registry, eventIds: ['evt-1'] })
    ).rejects.toThrow('check failed');
    expect(
      await raw.query(
        sql<{
          claimed_until: string | null;
        }>`SELECT claimed_until FROM outbox_deliveries`
      )
    ).toEqual([{ claimed_until: null }]);
  } finally {
    await raw.disconnect();
  }
});

function wrapPipelinedTxSpy(raw: SqlClient) {
  const modes: Array<SqlTransactionMode | undefined> = [];
  let pipelinedCommits = 0;
  const db: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    prepare: (q) => raw.prepare(q),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    transaction: (fn, mode) => {
      modes.push(mode);
      return raw.transaction((tx) => {
        attachPipelinedCommit(tx, () => {
          pipelinedCommits += 1;
        });
        return fn(tx);
      }, mode);
    },
  };
  return { db, modes, pipelinedCommits: () => pipelinedCommits };
}

test('drainOutbox uses serializable-pipelined-begin and pipelines commit after markDeliveryProcessed only on success', async () => {
  const clock = { now: () => Date.UTC(2026, 11, 9) };
  let shouldFail = false;
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'worker',
    on: Ping,
    handler: async () => {
      if (shouldFail) throw new Error('handler failed');
    },
  });
  const { raw, createId } = await announcedWithItsDelivery(registry, clock);
  try {
    const spy = wrapPipelinedTxSpy(raw);
    const ok = await drainOutbox({
      db: spy.db,
      clock,
      createId,
      registry,
      eventIds: ['evt-1'],
    });
    expect(ok.processed).toBe(1);
    expect(spy.modes).toEqual(['serializable-pipelined-begin']);
    expect(spy.pipelinedCommits()).toBe(1);

    shouldFail = true;
    await raw.transaction((tx) =>
      new Outbox({
        tx: withOutboxCausation(tx, 'save-2', registry),
        env: { now: () => new Date(clock.now()), createId },
      }).send({ id: 'evt-2', message: Ping({ n: 2 }) })
    );
    const failed = await drainOutbox({
      db: spy.db,
      clock,
      createId,
      registry,
      eventIds: ['evt-2'],
    });
    expect(failed.processed).toBe(0);
    expect(spy.pipelinedCommits()).toBe(1);
  } finally {
    await raw.disconnect();
  }
});

test('single-claim outbox delivery rolls back partial handler writes without SAVEPOINT outbox_delivery', async () => {
  const clock = { now: () => Date.UTC(2026, 11, 9) };
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'partial-writer',
    on: Ping,
    handler: async (ctx) => {
      await ctx.tx.run(sql`INSERT INTO outbox_notes (id) VALUES (${'leaked'})`);
      throw new Error('boom after write');
    },
  });
  const { raw, createId } = await announcedWithItsDelivery(registry, clock);
  try {
    await raw.run(sql`CREATE TABLE outbox_notes (id TEXT PRIMARY KEY)`);
    const tracker = wrapTracker(raw);
    const result = await drainOutbox({
      db: tracker.db,
      clock,
      createId,
      registry,
      eventIds: ['evt-1'],
    });
    expect(result.processed).toBe(0);
    expect(
      tracker.waveOf.filter((entry) =>
        entry.sql.includes('SAVEPOINT outbox_delivery')
      )
    ).toEqual([]);
    expect(
      await raw.query(sql<{ id: string }>`SELECT id FROM outbox_notes`)
    ).toEqual([]);
    const [delivery] = await raw.query(
      sql<{ attempts: number; last_error: string | null }>`
        SELECT attempts, last_error FROM outbox_deliveries WHERE consumer_id = ${'partial-writer'}
      `
    );
    expect(delivery?.attempts).toBe(1);
    expect(delivery?.last_error).toContain('boom after write');
  } finally {
    await raw.disconnect();
  }
});
