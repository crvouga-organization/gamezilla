import { afterEach, expect, test } from 'bun:test';
import { drainAndNotifyOutbox } from '@libs/app-root-server-ts/outbox-drain';
import { metrics } from '@opentelemetry/api';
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
import { recordingMeterProvider } from './recording-meter';

afterEach(() => metrics.disable());

const Moved = createMessageNamespace('delivery', 'clock')(
  'moved',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

const SERVER_MS = Date.parse('2026-11-30T09:00:00.000Z');

type DeliveryTiming = {
  readonly deviceSkewMs?: number;
  readonly roomCallMs?: number;
  readonly markMs?: number;
};

function slowToMark(db: SqlClient, takes: () => void): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => db.query(query),
    run: (query) => {
      if (query.sql.includes('SET processed_at')) takes();
      return db.run(query);
    },
    transaction: (body, mode) => db.transaction(body, mode),
  };
}

async function deliveryOutcomes({
  deviceSkewMs = 0,
  roomCallMs = 0,
  markMs = 0,
}: DeliveryTiming): Promise<string[]> {
  const outcomes: string[] = [];
  metrics.setGlobalMeterProvider(
    recordingMeterProvider((instrument, attrs) => {
      const target = attrs['app.sync.target'];
      if (instrument === 'sync.work.target' && target?.startsWith('delivery-'))
        outcomes.push(`${target}:${attrs['app.outcome']}`);
    })
  );
  let elapsedMs = 0;
  const clock = { now: () => SERVER_MS + elapsedMs };
  const stop = installSyncPerformance(clock.now, {
    cohort: () => 'server',
  });
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    let nextId = 0;
    const createId = () => `generated-${++nextId}`;
    const consumerRegistry = new OutboxConsumerRegistry();
    consumerRegistry.register(
      defineOutboxPassOn({
        id: 'pass-on',
        on: Moved,
        passOn: async () => {
          elapsedMs += roomCallMs;
        },
      })
    );
    await new Outbox({
      tx: db,
      env: {
        now: () => new Date(SERVER_MS + deviceSkewMs),
        serverNow: () => new Date(clock.now()),
        createId,
      },
    }).send({ id: 'move-1', message: Moved({ n: 1 }) });
    expect(
      await drainAndNotifyOutbox({
        db: slowToMark(db, () => {
          elapsedMs += markMs;
        }),
        clock,
        createId,
        consumerRegistry,
        pubsub: null,
        objectStore: new ObjectStoreImplInMemory(),
      })
    ).toBe(1);
    return outcomes;
  } finally {
    stop();
    await db.disconnect();
  }
}

// regression: outbox-delivery-timed-from-device-clock
test('a change passed on at once is good however far the device clock is behind', async () => {
  expect(await deliveryOutcomes({ deviceSkewMs: -5_000 })).toEqual([
    'delivery-fast:good',
    'delivery-tail:good',
  ]);
});

// regression: outbox-delivery-timed-from-device-clock
test('a change passed on at once is good however far the device clock is ahead', async () => {
  expect(await deliveryOutcomes({ deviceSkewMs: 5_000 })).toEqual([
    'delivery-fast:good',
    'delivery-tail:good',
  ]);
});

// regression: outbox-pass-on-timed-through-its-bookkeeping
test('a change is timed until its room has it, not until that is written down', async () => {
  expect(await deliveryOutcomes({ roomCallMs: 100, markMs: 1_000 })).toEqual([
    'delivery-fast:good',
    'delivery-tail:good',
  ]);
});

test('a change whose room is slow to take it is still late', async () => {
  expect(await deliveryOutcomes({ roomCallMs: 200 })).toEqual([
    'delivery-fast:bad',
    'delivery-tail:good',
  ]);
});
