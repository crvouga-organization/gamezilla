// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import { metrics } from '@opentelemetry/api';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { installSyncPerformance } from '@platform/observability-shared/metric-contract';
import {
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { recordingMeterProvider } from './recording-meter';

const Moved = createMessageNamespace('delivery', 'overlaps-lease')(
  'moved',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function slowLease(db: SqlClient, onLeased: () => void): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: async (query) => {
      if (query.sql.includes('SET claimed_until')) {
        await delay(180);
        onLeased();
      }
      return db.query(query);
    },
    run: (query) => db.run(query),
    transaction: (body, mode) => db.transaction(body, mode),
  };
}

test('a request pass-on reaches the room before its lease is granted', async () => {
  const outcomes: string[] = [];
  metrics.setGlobalMeterProvider(
    recordingMeterProvider((instrument, attrs) => {
      const target = attrs['app.sync.target'];
      if (instrument === 'sync.work.target' && target?.startsWith('delivery-'))
        outcomes.push(`${target}:${attrs['app.outcome']}`);
    })
  );
  const clock = { now: () => Date.now() };
  const stop = installSyncPerformance(clock.now, { cohort: () => 'server' });
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  let roomStarted = false;
  let leaseFinished = false;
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
          roomStarted = true;
          expect(leaseFinished).toBe(false);
          await delay(40);
          expect(leaseFinished).toBe(false);
        },
      })
    );
    await withRememberedOutboxEvents(async () => {
      await new Outbox({
        tx: db,
        env: { now: () => new Date(clock.now()), createId },
      }).send({ id: 'move-1', message: Moved({ n: 1 }) });
      expect(
        await drainAndNotifyOutbox({
          db: slowLease(db, () => {
            leaseFinished = true;
          }),
          clock,
          createId,
          consumerRegistry,
          eventIds: ['move-1'],
          pubsub: null,
          objectStore: new ObjectStoreImplInMemory(),
        })
      ).toBe(1);
    });
    expect(leaseFinished).toBe(true);
    expect(roomStarted).toBe(true);
    expect(outcomes).toEqual(['delivery-fast:good', 'delivery-tail:good']);
  } finally {
    stop();
    metrics.disable();
    await db.disconnect();
  }
});
