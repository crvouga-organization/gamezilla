import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { adaptPgClientAsPool } from '@pkgs/sql-client-postgres-server-ts/connect';
import { SqlClientImplPgClient } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-client';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';

function request(pinned = false) {
  const store = new Database(':memory:');
  store.run('CREATE TABLE receipts(id INTEGER PRIMARY KEY)');
  const calls: string[] = [];
  const owner = {
    query: (text: string) => {
      calls.push(text);
      if (text.startsWith('SET ')) return Promise.resolve({ rowCount: 0 });
      const result = store.run(text.startsWith('BEGIN') ? 'BEGIN' : text);
      return Promise.resolve({ rowCount: result.changes });
    },
    connect: () => Promise.resolve(),
    end: () => {
      store.close();
      return Promise.resolve();
    },
  };
  const scope = createPostgresDbScope('billing');
  const pool = adaptPgClientAsPool(
    owner,
    scope,
    pinned
      ? 'postgresql://test-pooler.local/app'
      : 'postgresql://test.local/app'
  );
  const db = new SqlClientImplPgClient(owner, scope, pinned);
  return {
    pool,
    db,
    calls,
    receipts: () => store.query('SELECT id FROM receipts ORDER BY id').all(),
    [Symbol.dispose]: () => store.close(),
  };
}
for (const pinned of [true, false]) {
  test(`pool callback is never acknowledged inside an unrelated transaction, pin ${String(pinned)}`, async () => {
    using f = request(pinned);
    const open = Promise.withResolvers<undefined>();
    const rollback = Promise.withResolvers<undefined>();
    const tx = f.db.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO receipts VALUES (1)`);
      open.resolve(undefined);
      await rollback.promise;
      throw new Error('cancel');
    });
    await open.promise;
    const notified = Promise.withResolvers<number>();
    const callback = (error: unknown, result: { rowCount: number }) =>
      error ? notified.reject(error) : notified.resolve(result.rowCount);
    Reflect.apply(f.pool.query, f.pool, [
      'INSERT INTO receipts VALUES (2)',
      callback,
    ]);
    rollback.resolve(undefined);
    const [cancelled, receipt] = await Promise.allSettled([
      tx,
      notified.promise,
    ]);
    expect(cancelled.status).toBe('rejected');
    expect(receipt).toEqual({ status: 'fulfilled', value: 1 });
    expect(f.receipts()).toEqual([{ id: 2 }]);
    expect(f.calls.indexOf('ROLLBACK')).toBeLessThan(
      f.calls.indexOf('INSERT INTO receipts VALUES (2)')
    );
  });
}

test('a checked out direct client holds the physical session until release', async () => {
  using f = request();
  const lease = await f.pool.connect();
  await lease.query('BEGIN');
  await lease.query('INSERT INTO receipts VALUES (1)');
  const other = f.db.run(sql`INSERT INTO receipts VALUES (2)`);
  const extra = f.pool.query('INSERT INTO receipts VALUES (3)');
  const undo = lease.query('ROLLBACK');
  lease.release();
  await Promise.all([undo, other, extra]);
  expect(f.receipts()).toEqual([{ id: 2 }, { id: 3 }]);
});

test('callback discard prevents subsequent queries through either interface', async () => {
  using f = request();
  const discarded = Promise.withResolvers<undefined>();
  const failure = new Error('broken session');
  f.pool.connect((error, client, done) => {
    if (!client) {
      discarded.reject(error);
      return;
    }
    done(failure);
    discarded.resolve(undefined);
  });
  await discarded.promise;
  await expect(f.pool.query('SELECT 1')).rejects.toBe(failure);
  await expect(f.db.run(sql`SELECT 2`)).rejects.toBe(failure);
  expect(f.calls).toEqual([]);
});

test('closing a request waits for accepted writes, rejects new work and closes the owner once', async () => {
  const events: string[] = [];
  const wait = Promise.withResolvers<undefined>();
  const owner = {
    query: async (text: string) => {
      events.push(text);
      await wait.promise;
      events.push('settled');
      return { rowCount: 1 };
    },
    connect: () => Promise.resolve(),
    end: () =>
      new Promise<void>((resolve) => {
        events.push('end');

        resolve();
      }),
  };
  const scope = createPostgresDbScope('public');
  const pool = adaptPgClientAsPool(owner, scope, 'postgresql://test.local/app');
  const db = new SqlClientImplPgClient(owner, scope);
  const accepted = pool.query('INSERT INTO receipts VALUES (3)');
  const close = pool.end();
  const again = db.disconnect();
  wait.resolve(undefined);
  await Promise.all([accepted, close, again]);
  expect(events).toEqual(['INSERT INTO receipts VALUES (3)', 'settled', 'end']);
  await expect(db.run(sql`SELECT 1`)).rejects.toThrow('closed');
  await expect(db.transaction(() => Promise.resolve(true))).rejects.toThrow(
    'closed'
  );
  await expect(pool.connect()).rejects.toThrow('closed');
  expect(events).toHaveLength(3);
});

test('a discarded checkout refuses already queued leases and later writes', async () => {
  using f = request();
  const lease = await f.pool.connect();
  const queued = f.pool.connect();
  lease.release(true);
  await expect(queued).rejects.toThrow('session discarded');
  await expect(f.pool.query('INSERT INTO receipts VALUES (5)')).rejects.toThrow(
    'session discarded'
  );
  expect(f.receipts()).toEqual([]);
});
