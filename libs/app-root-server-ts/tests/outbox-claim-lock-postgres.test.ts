import { expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

const Ping = createMessageNamespace('outbox', 'claim-lock')(
  'ping',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

const NOW = Date.parse('2026-12-16T12:00:00.000Z');
const CHECKS_CLAIM = /AND claimed_until = (\?|\$\d+)/;
const BY_PRIMARY_KEY = /WHERE id = (\?|\$\d+)/;
const INDEXABLE_PENDING =
  /AND processed_at IS NULL|AND available_at <= (\?|\$\d+)/;

function noting(client: SqlClient, statements: string[]): SqlClient {
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (query) => client.prepare(query),
    transaction: (body, mode) => client.transaction(body, mode),
    query: (query) => {
      statements.push(query.sql);
      return client.query(query);
    },
    run: (query) => {
      statements.push(query.sql);
      return client.run(query);
    },
  };
}

function notingTransactions(db: SqlClient, statements: string[]): SqlClient {
  return {
    ...noting(db, []),
    transaction: (body, mode) =>
      db.transaction((tx) => body(noting(tx, statements)), mode),
  };
}

async function openOutboxWithTwoDeliveries() {
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 31,
    now: () => new Date(NOW),
  });
  await db.connect();
  await reconcileOutboxPostgres(db, {
    dbScope: db.dbScope,
    alreadyInTransaction: false,
  });
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'work',
    on: Ping,
    handler: (_ctx, event) => {
      if (event.n === 2) {
        return Promise.reject(
          Object.assign(new Error('could not serialize access'), {
            code: '40001',
          })
        );
      }
      return Promise.resolve();
    },
  });
  let nextId = 0;
  const createId = () => `generated-${++nextId}`;
  const outbox = new Outbox({
    tx: db,
    env: { now: () => new Date(NOW), createId },
  });
  for (const n of [1, 2])
    await outbox.send({
      id: `event-${n}`,
      message: Ping({ n }),
      availableAt: new Date(NOW - 10 + n),
    });
  return { db, registry, createId };
}

// regression: outbox-claim-lock-reads-every-pending-delivery
test('a delivery checks its claim without reading the other pending deliveries', async () => {
  const { db, registry, createId } = await openOutboxWithTwoDeliveries();
  try {
    const statements: string[] = [];

    const result = await drainOutbox({
      db: notingTransactions(db, statements),
      clock: { now: () => NOW },
      registry,
      createId,
    });

    expect(result.processed).toBe(1);
    const checks = statements.filter((text) => CHECKS_CLAIM.test(text));
    expect(checks.length).toBeGreaterThanOrEqual(3);
    expect(checks.filter((text) => !BY_PRIMARY_KEY.test(text))).toEqual([]);
    expect(checks.filter((text) => INDEXABLE_PENDING.test(text))).toEqual([]);
    const rows = await db.query(sql<{
      event_id: string;
      processed: boolean;
      leased: boolean;
      deferred: boolean;
    }>`SELECT event_id, processed_at IS NOT NULL AS processed,
         claimed_until IS NOT NULL AS leased,
         available_at > ${new Date(NOW).toISOString()} AS deferred
       FROM outbox_deliveries ORDER BY event_id`);
    expect(rows).toEqual([
      { event_id: 'event-1', processed: true, leased: false, deferred: false },
      { event_id: 'event-2', processed: false, leased: false, deferred: true },
    ]);
  } finally {
    await db.disconnect();
  }
});
