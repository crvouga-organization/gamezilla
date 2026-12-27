import { expect, test } from 'bun:test';
import {
  createFaultController,
  createFaultInjectingSqlClient,
  faultyClient,
  interceptSql,
} from '@platform/sql-client-shared/fault-injecting-sql-client';
import {
  attachPipelinedCommit,
  attachSnapshotCompanion,
  getSnapshotCompanion,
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

test('every route to the database passes the gate, except hanging up', async () => {
  using store = accounts('a');
  const inner: SqlClient = { ...store.client };
  attachSnapshotCompanion(inner, async (query, companion) => ({
    rows: await store.client.query(query),
    companion: await store.client.query(companion),
  }));
  const seen: string[] = [];
  const db = interceptSql(inner, (statements, run, operation) => {
    seen.push(`${operation} ${String(statements.length)}`);
    return run();
  });
  await db.connect();
  const snapshot = await getSnapshotCompanion(db)?.(read, read);
  expect(snapshot).toEqual({
    rows: [{ balance: 500 }],
    companion: [{ balance: 500 }],
  });
  await db.run(debit);
  expect(await db.query(read)).toEqual([{ balance: 499 }]);
  await db.transaction((tx) => tx.run(debit));
  await db.disconnect();
  expect(seen).toEqual([
    'connect 0',
    'query 2',
    'run 1',
    'query 1',
    'transaction 0',
    'run 1',
  ]);
});

test('a controller counts commits and recognizes only the failure it injected', async () => {
  using store = accounts('a');
  const faults = createFaultController();
  const db = faultyClient(store.client, faults);
  const debitOnce = () => db.transaction((tx) => tx.run(debit));
  faults.arm({ kind: 'ambiguous-commit', at: 2 });
  await debitOnce();
  expect([faults.commits, faults.injected]).toEqual([1, false]);
  expect(faults.isInjected(new Error('other'))).toBe(false);
  const lost: unknown = await debitOnce().catch((error: unknown) => error);
  expect([faults.commits, faults.injected]).toEqual([2, true]);
  expect(faults.isInjected(lost)).toBe(true);
  expect(faults.isInjected(new Error('other'))).toBe(false);
  expect(await store.client.query(read)).toEqual([{ balance: 498 }]);
});

test('a broken database fails every call and reports what was asked of it', async () => {
  using store = accounts('a');
  const faults = createFaultInjectingSqlClient(store.client);
  let changes = 0;
  const stop = faults.client.onChanged(() => {
    changes += 1;
  });
  faults.notifyChanged();
  stop();
  faults.notifyChanged();
  expect(changes).toBe(1);
  expect(await faults.client.query(read)).toEqual([{ balance: 500 }]);
  await faults.client.resetDatabase();
  faults.breakWith(() => new Error('gone'));
  await expect(faults.client.query(read)).rejects.toThrow('gone');
  await expect(faults.client.resetDatabase()).rejects.toThrow('gone');
  faults.hang();
  const waiting = faults.client.query(read).then(() => 'answered');
  const healthy = store.client.query(read).then(() => 'silent');
  expect(await Promise.race([waiting, healthy])).toBe('silent');
  await faults.client.disconnect();
  expect([faults.calls(), faults.resets(), faults.disconnects()]).toEqual([
    5, 2, 1,
  ]);
});
