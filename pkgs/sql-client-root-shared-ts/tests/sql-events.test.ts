import { expect, test } from 'bun:test';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { SqlClientImplAgnostic } from '@pkgs/sql-client-root-shared-ts/impl-agnostic';
import { SqlClientWithPubSub } from '@pkgs/sql-client-root-shared-ts/impl-with-pub-sub';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { accounts } from './sqlite-fixture';

function observed(client: SqlClient, drop?: string) {
  const events: unknown[] = [];
  const bus: PubSub = {
    publish(topic, data) {
      expect(topic).toBe('audit');
      events.push(data);
      if (
        drop &&
        typeof data === 'object' &&
        data !== null &&
        'type' in data &&
        data.type === drop
      )
        return Promise.reject(new Error('observer unavailable'));
      return Promise.resolve();
    },
    subscribe: () => () => {},
    status: () => 'connected',
    onStatus: () => () => {},
    close: () => {},
  };
  let now = 0;
  return {
    events,
    db: new SqlClientWithPubSub(
      new SqlClientImplAgnostic(client),
      bus,
      () => (now += 2),
      'audit'
    ),
  };
}

test('events preserve caller parameters, isolation and the database work preceding a commit', async () => {
  using store = accounts('A');
  const { db, events } = observed(store.client);
  await db.connect();
  const params = [2, 'A'];
  await db.transaction(async (tx) => {
    await tx.run(sql`UPDATE accounts SET balance=balance+1 WHERE id=${'A'}`);
    await tx
      .prepare(
        sql<{ id: string }>`UPDATE accounts SET balance=balance+? WHERE id=?`
      )
      .run(params);
    params[1] = 'B';
    const rows = await tx
      .prepare(
        sql<{ balance: number }>`SELECT balance FROM accounts WHERE id=?`
      )
      .query(['A']);
    expect(rows).toEqual([{ balance: 503 }]);
  }, 'read-committed');
  await db.query(sql<{ id: string }>`SELECT id FROM accounts`);
  await db.disconnect();
  expect(store.modes).toEqual(['read-committed']);
  expect(events).toMatchObject([
    { type: 'connect' },
    { type: 'transaction:begin' },
    { type: 'run', params: ['A'], durationMs: 2, result: { changes: 1 } },
    { type: 'run', params: [2, 'A'] },
    { type: 'query', params: ['A'], rowCount: 1 },
    { type: 'transaction:commit', durationMs: 14 },
    { type: 'query', rowCount: 1 },
    { type: 'disconnect' },
  ]);
});

test('a failed commit notification never announces a rollback for already committed data', async () => {
  using store = accounts('A');
  const { db, events } = observed(store.client, 'transaction:commit');
  await expect(
    db.transaction(async (tx) => {
      return tx.run(sql`UPDATE accounts SET balance=400`);
    })
  ).rejects.toMatchObject({
    committed: true,
    notificationError: { message: 'observer unavailable' },
  });
  expect(store.db.query('SELECT balance FROM accounts').get()).toEqual({
    balance: 400,
  });
  expect(events).toMatchObject([
    { type: 'transaction:begin' },
    { type: 'run' },
    { type: 'transaction:commit' },
  ]);
});

test('rollback events retain the original database error and restored state', async () => {
  using store = accounts('A');
  const { db, events } = observed(store.client);
  const failure = new Error('cancelled');
  await expect(
    db.transaction(async (tx) => {
      await tx.run(sql`UPDATE accounts SET balance=400`);
      throw failure;
    })
  ).rejects.toBe(failure);
  expect(store.db.query('SELECT balance FROM accounts').get()).toEqual({
    balance: 500,
  });
  expect(events).toMatchObject([
    { type: 'transaction:begin' },
    { type: 'run' },
    { type: 'transaction:rollback', durationMs: 6, error: failure },
  ]);
});

test('an offline rollback observer cannot hide the actual application failure', async () => {
  using store = accounts('A');
  const { db } = observed(store.client, 'transaction:rollback');
  const failure = new Error('overdraft');
  await expect(
    db.transaction(async (tx) => {
      await tx.run(sql`UPDATE accounts SET balance=100`);
      throw failure;
    })
  ).rejects.toBe(failure);
  expect(store.db.query('SELECT balance FROM accounts').get()).toEqual({
    balance: 500,
  });
});
