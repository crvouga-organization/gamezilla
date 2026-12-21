import { expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { withOutboxCausation } from '@pkgs/outbox-shared-ts/causation';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

const Saved = createMessageNamespace('outbox', 'send-reads')(
  'saved',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

const NOW = '2026-12-14T12:00:00.000Z';
const DUE = '2026-12-14T12:05:00.000Z';
const READS_EVENTS = /\b(FROM|JOIN)\s+outbox_events\b/i;

function registryOf(...ids: readonly string[]): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  for (const id of ids)
    registry.register({
      id,
      on: Saved,
      handler: () => Promise.resolve(),
    });
  return registry;
}

function recording(tx: SqlTx, statements: string[]): SqlTx {
  return {
    query: (query) => {
      statements.push(query.sql);
      return tx.query(query);
    },
    run: (query) => {
      statements.push(query.sql);
      return tx.run(query);
    },
  };
}

// regression: outbox-send-reads-events-inside-the-save
test('a save records its events and deliveries without reading the event table', async () => {
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 23,
    now: () => new Date(NOW),
  });
  await db.connect();
  try {
    await reconcileOutboxPostgres(db, {
      dbScope: db.dbScope,
      alreadyInTransaction: false,
    });
    await syncOutboxSubscriptions(db, {
      clock: { now: () => Date.parse(NOW) },
      registry: registryOf('subscribed'),
    });
    const statements: string[] = [];
    const send = () =>
      db.transaction((tx) =>
        new Outbox({
          tx: withOutboxCausation(
            recording(tx, statements),
            'save',
            registryOf('subscribed', 'local')
          ),
          env: { now: () => new Date(NOW), createId: () => 'evt' },
        }).send({
          id: 'evt',
          message: Saved({ n: 1 }),
          availableAt: new Date(DUE),
        })
      );
    await send();
    await send();

    expect(statements.filter((text) => READS_EVENTS.test(text))).toEqual([]);
    const rows = await db.query(sql<{
      consumer_id: string;
      event_id: string;
      due: boolean;
    }>`SELECT consumer_id, event_id, available_at = ${DUE} AS due
       FROM outbox_deliveries ORDER BY consumer_id`);
    expect(rows).toEqual([
      { consumer_id: 'local', event_id: 'evt', due: true },
      { consumer_id: 'subscribed', event_id: 'evt', due: true },
    ]);
  } finally {
    await db.disconnect();
  }
});
