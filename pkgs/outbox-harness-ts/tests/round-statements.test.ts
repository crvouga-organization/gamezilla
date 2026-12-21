import { expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { runOutboxDrainRound } from '@pkgs/outbox-shared-ts/drain-round';
import {
  defineRecurringOutboxConsumer,
  ensureRecurringOutboxEvents,
  isOutboxRecurringSlot,
} from '@pkgs/outbox-shared-ts/recurring';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { openDueWork, Ping } from './due-work-fixture';

const due = createMessageNamespace('outbox', 'round-statements')(
  'due',
  (value): value is { slotMs: number } =>
    isPlainRecord(value) && isOutboxRecurringSlot(value)
);

function verbOf(query: Sql<unknown>): string {
  return query.sql.trimStart().split(/\s+/, 1)[0] ?? '';
}

function recording(db: SqlClient) {
  const sent: string[] = [];
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (query) => {
      sent.push(verbOf(query));
      return db.query(query);
    },
    run: (query) => {
      sent.push(verbOf(query));
      return db.run(query);
    },
    prepare: (query) => db.prepare(query),
    transaction: (body, mode) => {
      sent.push('BEGIN');
      return db.transaction(body, mode);
    },
  };
  return { client, take: () => sent.splice(0) };
}

// regression: scheduled-round-wrapped-single-statements-in-transactions
test('a round opens a transaction only to send a recurring slot that is new', async () => {
  const h = await openDueWork();
  try {
    h.registry.register(
      defineRecurringOutboxConsumer({
        id: 'every-minute',
        on: due,
        everyMs: 60_000,
        handler: () => Promise.resolve(),
      })
    );
    h.registry.register({
      id: 'ping',
      on: Ping,
      handler: () => Promise.resolve(),
    });
    const recorded = recording(h.db);
    const round = () =>
      runOutboxDrainRound({ ...h.deps, db: recorded.client }, () =>
        ensureRecurringOutboxEvents(recorded.client, h.deps)
      );

    await round();
    expect(recorded.take()).toEqual([
      'INSERT',
      'SELECT',
      'BEGIN',
      'WITH',
      'UPDATE',
    ]);
    await round();
    expect(recorded.take()).toEqual(['INSERT', 'SELECT', 'WITH', 'UPDATE']);
    h.advance(60_000);
    await round();
    expect(recorded.take()).toContain('BEGIN');
  } finally {
    await h.db.disconnect();
  }
});
