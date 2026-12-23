import { expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { hasDueOutboxWork } from '@pkgs/outbox-shared-ts/due-work';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { interceptClient } from './intercept-client';

const ns = createMessageNamespace('outbox', 'statements');

function countingClient(db: SqlClient): {
  readonly client: SqlClient;
  readonly statements: () => number;
} {
  let statements = 0;
  const client = interceptClient(db, () => () => {
    statements += 1;
  });
  return { client, statements: () => statements };
}

async function drainStatements(
  consumerCount: number,
  pending: boolean
): Promise<{ statements: number; delivered: number }> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    const clock = { now: () => Date.parse('2026-10-01T00:00:00.000Z') };
    let nextId = 0;
    const createId = () => `event-${++nextId}`;
    const registry = new OutboxConsumerRegistry();
    const types = Array.from({ length: consumerCount }, (_, index) =>
      ns(
        `ping-${index}`,
        (value): value is { n: number } =>
          isPlainRecord(value) && typeof value['n'] === 'number'
      )
    );
    let delivered = 0;
    types.forEach((type, index) => {
      registry.register({
        id: `consumer-${index}`,
        on: type,
        handler: () => {
          delivered += 1;
          return Promise.resolve();
        },
      });
    });
    if (pending) {
      const outbox = new Outbox({
        tx: db,
        env: { now: () => new Date(clock.now()), createId },
      });
      for (const [index, type] of types.entries())
        await outbox.send({
          id: `event-${index}`,
          message: type({ n: index }),
        });
    }
    const counted = countingClient(db);
    await drainOutbox({ db: counted.client, clock, createId, registry });
    return { statements: counted.statements(), delivered };
  } finally {
    await db.disconnect();
  }
}

// regression: outbox-drain-statement-per-consumer
test('an idle drain sends the same few statements however many consumers are registered', async () => {
  const one = await drainStatements(1, false);
  const many = await drainStatements(33, false);
  expect(many.statements).toBe(one.statements);
  expect(many.statements).toBeLessThanOrEqual(3);
});

test('a drain sends a constant number of statements to make deliveries for every consumer', async () => {
  const few = await drainStatements(2, true);
  const many = await drainStatements(33, true);
  const perDelivery = (few.statements - 3) / 2;
  expect(many.delivered).toBe(33);
  expect(many.statements).toBe(3 + perDelivery * 33);
});

test('missing-delivery and due-work checks anti-join expected consumers instead of running a correlated COUNT(*)', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    const clock = { now: () => Date.parse('2026-10-01T00:00:00.000Z') };
    let nextId = 0;
    const createId = () => `event-${++nextId}`;
    const registry = new OutboxConsumerRegistry();
    const ping = ns(
      'anti-join-ping',
      (value): value is { n: number } =>
        isPlainRecord(value) && typeof value['n'] === 'number'
    );
    const seen: string[] = [];
    registry.register({
      id: 'consumer-a',
      on: ping,
      handler: () => {
        seen.push('consumer-a');
        return Promise.resolve();
      },
    });
    registry.register({
      id: 'consumer-b',
      on: ping,
      handler: () => {
        seen.push('consumer-b');
        return Promise.resolve();
      },
    });
    const outbox = new Outbox({
      tx: db,
      env: { now: () => new Date(clock.now()), createId },
    });
    await outbox.send({ id: 'ev-1', message: ping({ n: 1 }) });

    const statements: string[] = [];
    const tracked = interceptClient(db, () => (query) => {
      statements.push(query);
    });

    expect(await hasDueOutboxWork({ db: tracked, clock, registry })).toBe(true);
    await drainOutbox({ db: tracked, clock, createId, registry });
    expect(seen.sort()).toEqual(['consumer-a', 'consumer-b']);
    expect(await hasDueOutboxWork({ db: tracked, clock, registry })).toBe(
      false
    );

    const missingChecks = statements.filter((s) =>
      s.includes('FROM outbox_events AS e')
    );
    expect(missingChecks.length).toBeGreaterThanOrEqual(3);
    for (const statement of missingChecks) {
      expect(statement).toContain('NOT EXISTS');
      expect(statement).not.toContain('COUNT(*)');
    }
  } finally {
    await db.disconnect();
  }
});
