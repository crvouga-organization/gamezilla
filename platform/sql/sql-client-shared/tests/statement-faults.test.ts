import { expect, test } from 'bun:test';
import {
  createFaultController,
  createFaultInjectingSqlClient,
  faultyClient,
} from '@platform/sql-client-shared/fault-injecting-sql-client';
import {
  attachPipelinedCommit,
  type SqlClient,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { accounts } from './sqlite-fixture';

const read = sql<{ balance: number }>`SELECT balance FROM accounts`;
const debit = sql<
  Record<string, unknown>
>`UPDATE accounts SET balance = balance - 1`;

test('a prepared execution can fail on any reuse and roll back prior work', async () => {
  using store = accounts('a');
  const faults = createFaultController();
  const db = faultyClient(store.client, faults);
  for (const at of [1, 2, 3]) {
    faults.arm({ kind: 'fail', at });
    const result = db.transaction(async (tx) => {
      const prepared = tx.prepare(debit);
      await prepared.run();
      await prepared.run();
      await tx.prepare(read).query();
    }, 'foreground-local-write');
    await expect(result).rejects.toThrow('injected failure');
    expect(faults.statements).toHaveLength(at);
    expect(faults.committed).toBe(false);
    expect(await store.client.query(read)).toEqual([{ balance: 500 }]);
  }
  expect(store.modes).toEqual(Array(3).fill('foreground-local-write'));
  expect(db.runBatch).toBeUndefined();
});

test('only the outer durable commit loses its answer, once', async () => {
  using store = accounts('a');
  const faults = createFaultController();
  const inner: SqlClient = {
    ...store.client,
    transaction: (body) =>
      store.client.transaction((tx) =>
        body({ ...tx, transaction: (nested) => nested(tx) })
      ),
  };
  const db = faultyClient(inner, faults);
  faults.arm({ kind: 'ambiguous-commit' });
  const result = db.transaction(async (tx) => {
    await tx.transaction((nested) => nested.run(debit));
    expect(faults.committed).toBe(false);
    await tx.run(debit);
  });
  await expect(result).rejects.toThrow('connection lost after COMMIT');
  expect(faults.committed).toBe(true);
  expect(await db.transaction((tx) => tx.query(read))).toEqual([
    { balance: 498 },
  ]);
});

test('a native batch stays intact and cannot bypass either SQL fault gate', async () => {
  using store = accounts('a');
  const calls: number[] = [];
  const inner: SqlClient = {
    ...store.client,
    async runBatch(statements) {
      calls.push(statements.length);
    },
  };
  attachPipelinedCommit(inner, () => calls.push(0));
  const faults = createFaultController();
  const db = faultyClient(inner, faults);
  faults.arm({ kind: 'lose-connection', at: 2 });
  await expect(db.runBatch?.([debit, debit])).rejects.toThrow('statement 2');
  expect(calls).toEqual([]);
  faults.disarm();
  await db.runBatch?.([debit, debit]);
  expect(schedulePipelinedCommit(db)).toBe(true);
  const broken = createFaultInjectingSqlClient(inner);
  broken.failNextCallWith(new Error('unavailable'));
  await expect(broken.client.runBatch?.([debit])).rejects.toThrow(
    'unavailable'
  );
  expect(calls).toEqual([2, 0]);
});
