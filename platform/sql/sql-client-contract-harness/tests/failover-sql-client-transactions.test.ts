import { afterEach, describe, expect, test } from 'bun:test';
import { STORAGE_FAULTS } from '@platform/sql-client-shared/storage-faults';
import sql from '@platform/sql-shared/sql';
import { insert, opened, READ_ALL, world } from './failover-sql-client-world';
import { disconnectAll } from './harness-helpers';

afterEach(async () => {
  await disconnectAll(opened);
});

describe('transactions', () => {
  registerCallerErrorTransactionTests();
  registerBodyTransactionTests();
});

function registerCallerErrorTransactionTests(): void {
  test('an error from the caller rolls back and is not a failure', async () => {
    const { client, failovers } = await world();
    const refusal = new Error('NO_HARD_DELETE');
    await expect(
      client.transaction(async (tx) => {
        await tx.run(insert('b', 'half'));
        throw refusal;
      })
    ).rejects.toBe(refusal);
    expect(client.failedOver()).toBe(false);
    expect(failovers).toEqual([]);
    expect(await client.query(READ_ALL)).toEqual([{ k: 'a', v: 'stored' }]);
  });

  test('a caller error that reads like a storage failure is still the caller’s', async () => {
    const { client } = await world();
    const lookalike = new Error('SQLITE_CORRUPT said the validation rule');
    await expect(
      client.transaction(async () => {
        throw lookalike;
      })
    ).rejects.toBe(lookalike);
    expect(client.failedOver()).toBe(false);
  });

  test('a statement error inside the body reaches the body and the caller', async () => {
    const { client } = await world();
    await expect(
      client.transaction(async (tx) => {
        await tx.run(insert('a', 'dup'));
      })
    ).rejects.toThrow(/UNIQUE|constraint/i);
    expect(client.failedOver()).toBe(false);
  });
}

function registerBodyTransactionTests(): void {
  test('a body that hides a statement error is told that nothing was saved', async () => {
    const { client } = await world();
    const saving = client.transaction(async (tx) => {
      await tx.run(insert('b', 'half'));
      await Promise.allSettled([tx.run(insert('a', 'dup'))]);
      return 'saved';
    });
    await expect(saving).rejects.toThrow('rolled back');
    expect(client.failedOver()).toBe(false);
    expect(await client.query(READ_ALL)).toEqual([{ k: 'a', v: 'stored' }]);
  });

  test('a body that goes back before a failed statement carries on', async () => {
    const { client } = await world();
    const rows = await client.transaction(async (tx) => {
      await tx.run(sql`SAVEPOINT before`);
      await Promise.allSettled([tx.run(insert('a', 'dup'))]);
      await tx.run(sql`ROLLBACK TO SAVEPOINT before`);
      await tx.run(sql`UPDATE client_kv SET v = 'merged' WHERE k = 'a'`);
      return tx.query(READ_ALL);
    });
    expect(rows).toEqual([{ k: 'a', v: 'merged' }]);
    expect(client.failedOver()).toBe(false);
  });

  test('a body runs again on the fresh database when storage fails first', async () => {
    const { client, faulty } = await world();
    faulty.breakWith(STORAGE_FAULTS.corrupt);
    let runs = 0;
    const rows = await client.transaction(async (tx) => {
      runs += 1;
      await tx.run(insert('t', 'tx'));
      return tx.query(READ_ALL);
    });
    expect(rows).toEqual([{ k: 't', v: 'tx' }]);
    expect(runs).toBe(1);
    expect(client.failedOver()).toBe(true);
  });

  test('storage that fails inside the body fails over and runs it again', async () => {
    const { client, faulty } = await world();
    let runs = 0;
    const rows = await client.transaction(async (tx) => {
      runs += 1;
      if (runs === 1) faulty.breakWith(STORAGE_FAULTS.io);
      await tx.run(insert('t', 'tx'));
      return tx.query(READ_ALL);
    });
    expect(rows).toEqual([{ k: 't', v: 'tx' }]);
    expect(runs).toBe(2);
  });

  test('a nested transaction joins the outer one', async () => {
    const { client } = await world();
    const rows = await client.transaction(async (outer) =>
      outer.transaction(async (inner) => {
        await inner.run(insert('n', 'nested'));
        return inner.query(READ_ALL);
      })
    );
    expect(rows).toHaveLength(2);
  });
}
