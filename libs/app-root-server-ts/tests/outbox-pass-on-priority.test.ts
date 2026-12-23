import { afterEach, expect, test } from 'bun:test';
import { drainAndNotifyOutbox } from '@libs/app-root-server-ts/outbox-drain';
import { metrics } from '@opentelemetry/api';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import {
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { recordingMeterProvider } from './recording-meter';

afterEach(() => metrics.disable());

const ns = createMessageNamespace('delivery', 'priority');
const hasNumber = (value: unknown): value is { n: number } =>
  isPlainRecord(value) && typeof value['n'] === 'number';
const Settled = ns('settled', hasNumber);
const Backlog = ns('backlog', hasNumber);
const Moved = ns('moved', hasNumber);

const SERVER_MS = Date.parse('2026-11-30T09:04:00.000Z');

function recordDeliveryOutcomes(): string[] {
  const outcomes: string[] = [];
  metrics.setGlobalMeterProvider(
    recordingMeterProvider((instrument, attrs) => {
      const target = attrs['app.sync.target'];
      if (instrument === 'sync.work.target' && target?.startsWith('delivery-'))
        outcomes.push(`${target}:${attrs['app.outcome']}`);
    })
  );
  return outcomes;
}

function registerScheduledBatchConsumers(
  registry: OutboxConsumerRegistry,
  order: string[],
  advance: (ms: number) => void
): void {
  registry.register({
    id: 'background-settle',
    delivery: 'background',
    on: Settled,
    handler: async (ctx, payload) => {
      order.push(`settle:${payload.n}`);
      await new Outbox({
        tx: ctx.tx,
        env: {
          now: () => new Date(ctx.clock.now()),
          serverNow: () => new Date(ctx.clock.now()),
          createId: ctx.createId,
        },
      }).send({ id: 'child-pass-on', message: Moved({ n: payload.n }) });
    },
  });
  registry.register({
    id: 'background-telemetry',
    delivery: 'background',
    on: Backlog,
    handler: (_ctx, payload) => {
      advance(600);
      order.push(`telemetry:${payload.n}`);
      return Promise.resolve();
    },
  });
  registry.register(
    defineOutboxPassOn({
      id: 'match-room-state',
      on: Moved,
      passOn: (_ctx, payload) => {
        advance(20);
        order.push(`pass-on:${payload.n}`);
        return Promise.resolve();
      },
    })
  );
}

test('a scheduled batch delivers a foreground pass-on child before a slow background sibling runs', async () => {
  const outcomes = recordDeliveryOutcomes();
  let nowMs = SERVER_MS;
  const clock = { now: () => nowMs };
  const stop = installSyncPerformance(clock.now, { cohort: () => 'server' });
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  const order: string[] = [];
  try {
    await reconcileOutbox(db);
    let nextId = 0;
    const createId = () => `scheduled-child-${++nextId}`;
    const registry = new OutboxConsumerRegistry();
    registerScheduledBatchConsumers(registry, order, (ms) => {
      nowMs += ms;
    });
    await new Outbox({
      tx: db,
      env: { now: () => new Date(SERVER_MS - 2_000), createId },
    }).send({ id: 'settle-1', message: Settled({ n: 1 }) });
    await new Outbox({
      tx: db,
      env: { now: () => new Date(SERVER_MS - 1_000), createId },
    }).send({ id: 'telemetry-1', message: Backlog({ n: 1 }) });
    const processed = await drainAndNotifyOutbox({
      db,
      clock,
      createId,
      consumerRegistry: registry,
      pubsub: null,
      objectStore: new ObjectStoreImplInMemory(),
      limit: 6,
    });
    expect(processed).toBe(3);
    expect(order).toEqual(['settle:1', 'pass-on:1', 'telemetry:1']);
    expect(outcomes).toEqual(['delivery-fast:good', 'delivery-tail:good']);
  } finally {
    stop();
    await db.disconnect();
  }
});

function gateTopicSeqQueries(db: SqlClient) {
  let notifyFinished = false;
  let releaseNotify: (() => void) | undefined;
  const observedDb: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: async (query) => {
      if (query.sql.includes('sync_engine_topic_seq')) {
        await new Promise<void>((resolve) => {
          releaseNotify = resolve;
        });
        notifyFinished = true;
      }
      return db.query(query);
    },
    run: (query) => db.run(query),
    transaction: (body, mode) => db.transaction(body, mode),
  };
  return {
    observedDb,
    notifyFinished: () => notifyFinished,
    releaseNotify: () => releaseNotify?.(),
  };
}

function registerScopedChainedConsumers(
  registry: OutboxConsumerRegistry,
  onPassOn: () => void
): void {
  registry.register({
    id: 'parent',
    on: Settled,
    handler: async (ctx, payload) => {
      await new Outbox({
        tx: ctx.tx,
        env: {
          now: () => new Date(ctx.clock.now()),
          serverNow: () => new Date(ctx.clock.now()),
          createId: ctx.createId,
        },
      }).send({ id: 'chained-pass-on', message: Moved({ n: payload.n }) });
      return { notifyUserIds: ['alice'] };
    },
  });
  registry.register(
    defineOutboxPassOn({
      id: 'child-pass-on',
      on: Moved,
      passOn: () => {
        onPassOn();
        return Promise.resolve();
      },
    })
  );
}

test('a scoped pass kicks a chained pass-on before waiting for parent push notification queries', async () => {
  const clock = { now: () => SERVER_MS };
  const stop = installSyncPerformance(clock.now, { cohort: () => 'server' });
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  let passOnStartedBeforeNotifyFinished = false;
  try {
    await reconcileOutbox(db);
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    let nextId = 0;
    const createId = () => `scoped-child-${++nextId}`;
    const registry = new OutboxConsumerRegistry();
    const gate = gateTopicSeqQueries(db);
    registerScopedChainedConsumers(registry, () => {
      passOnStartedBeforeNotifyFinished = !gate.notifyFinished();
      gate.releaseNotify();
    });
    await new Outbox({
      tx: db,
      env: { now: () => new Date(SERVER_MS), createId },
    }).send({ id: 'parent-1', message: Settled({ n: 1 }) });
    const processed = await drainAndNotifyOutbox({
      db: gate.observedDb,
      clock,
      createId,
      consumerRegistry: registry,
      eventIds: ['parent-1'],
      pubsub: {
        publish: () => Promise.resolve(undefined),
        subscribe: () => () => undefined,
        status: () => 'connected',
        onStatus: () => () => undefined,
        close: () => undefined,
      },
      objectStore: new ObjectStoreImplInMemory(),
    });
    expect(processed).toBe(2);
    expect(passOnStartedBeforeNotifyFinished).toBe(true);
    expect(gate.notifyFinished()).toBe(true);
  } finally {
    stop();
    await db.disconnect();
  }
});
