import { expect, test } from 'bun:test';
import { SqlClientImplPgClient } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-client';
import {
  createPgSessionTxControl,
  pgRawQueryWithSearchPathPin,
  wrapPgPoolWithSearchPathPin,
} from '@pkgs/sql-client-postgres-shared-ts/impl-pg-shared';
import { pgSessionGate } from '@pkgs/sql-client-postgres-shared-ts/session-gate';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { scope, session } from './pg-session';

function owner(pool: ReturnType<typeof session>['pool']) {
  const closed: string[] = [];
  const client = {
    query: pool.query,
    connect: () => Promise.resolve(),
    end: () =>
      new Promise<void>((resolve) => {
        closed.push('closed');

        resolve();
      }),
  };
  return {
    closed,
    gate: pgSessionGate(client),
    db: new SqlClientImplPgClient(client, scope),
  };
}

test('one lease drains both independent reads and excludes other writers until its rollback', async () => {
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  using f = session({
    onQuery: async (text) => {
      if (text === 'SELECT 1') await first.promise;
      if (text === 'SELECT 2') await second.promise;
    },
  });
  const { gate, db } = owner(f.pool);
  const a = db.run(sql`SELECT 1`);
  const b = db.run(sql`SELECT 2`);
  const lease = gate.acquire();
  const later = db.run(sql`INSERT INTO balances VALUES (${9},${175})`);
  const another = gate.acquire();
  second.resolve(undefined);
  await b;
  expect(f.calls).toEqual(['SELECT 1', 'SELECT 2']);
  first.resolve(undefined);
  await a;
  const release = await lease;
  await f.pool.query('BEGIN');
  await f.pool.query('INSERT INTO balances VALUES (7,20)');
  expect(f.store.query('SELECT * FROM balances').all()).toEqual([
    { id: 7, amount: 20 },
  ]);
  await f.pool.query('ROLLBACK');
  release();
  const releaseAgain = await another;
  expect((await later).changes).toBe(1);
  expect(f.store.query('SELECT * FROM balances').all()).toEqual([
    { id: 9, amount: 175 },
  ]);
  releaseAgain(false);
  await gate.close();
});

test('closing waits for the lease and queued write, rejects new work and merges shutdown', async () => {
  using f = session();
  const { gate, db, closed } = owner(f.pool);
  const release = await gate.acquire();
  const write = db.run(sql`INSERT INTO balances VALUES (6,18)`);
  const close = gate.close();
  expect(gate.close()).toBe(close);
  const disconnect = db.disconnect();
  await expect(gate.acquire()).rejects.toThrow('closed');
  await expect(db.run(sql`SELECT 1`)).rejects.toThrow('closed');
  expect(closed).toEqual([]);
  expect(f.calls).toEqual([]);
  release();
  await Promise.all([close, disconnect, write]);
  expect(closed).toEqual(['closed']);
  expect(f.store.query('SELECT * FROM balances').all()).toEqual([
    { id: 6, amount: 18 },
  ]);
});

for (const reason of [true, new Error('transport lost')]) {
  test(
    'a discarded lease fails pending and new work without affecting a different owner, ' +
      String(reason),
    async () => {
      using f = session();
      const { gate, db, closed } = owner(f.pool);
      const release = await gate.acquire();
      const queued = gate.acquire();
      const write = db.run(sql`INSERT INTO balances VALUES (6,18)`);
      release(reason);
      const failure = await queued.catch((error: unknown) => error);
      if (reason === true)
        expect(failure).toMatchObject({
          message: 'Postgres session discarded',
        });
      else expect(failure).toBe(reason);
      await expect(write).rejects.toBe(failure);
      await expect(gate.acquire()).rejects.toBe(failure);
      await expect(db.transaction(() => Promise.resolve(42))).rejects.toBe(
        failure
      );
      expect(f.calls).toEqual([]);
      await db.disconnect();
      expect(closed).toEqual(['closed']);
      using healthy = session();
      expect(
        (
          await owner(healthy.pool).db.run(
            sql`INSERT INTO balances VALUES (1,8)`
          )
        ).changes
      ).toBe(1);
    }
  );
}

test('a callback checkout with early release discards its failed rollback before notifying the caller', async () => {
  const offline = new Error('rollback disconnected');
  using f = session({ rollbackError: offline });
  const pool = wrapPgPoolWithSearchPathPin(f.pool, scope);
  const notified = Promise.withResolvers<unknown>();
  const events: unknown[] = [];
  pool.connect((error, lease, done) => {
    if (!lease) {
      notified.reject(error);
      return;
    }
    const callback = (failure: unknown, result: unknown) => {
      events.push([result, f.calls.at(-1), [...f.releases]]);
      done();
      notified.resolve(failure);
    };
    Reflect.apply(lease.query, lease, [
      'INSERT INTO balances VALUES (1,-1)',
      callback,
    ]);
    done();
    events.push([...f.releases]);
  });
  const failure = await notified.promise;
  expect(failure).toBeInstanceOf(AggregateError);
  expect(failure instanceof AggregateError && failure.errors[1]).toBe(offline);
  expect(events).toEqual([[], [undefined, 'ROLLBACK', [true]]]);
  expect(f.releases).toEqual([true]);
});

test('direct statements bind native placeholders without opening a transaction', async () => {
  using f = session();
  const options = {
    queryable: f.pool,
    execQuery: f.pool.query,
    dbScope: scope,
    pinSearchPathEachQuery: false,
  };
  await pgRawQueryWithSearchPathPin({
    ...options,
    text: 'INSERT INTO balances VALUES ($1,$2)',
    values: [3, 45],
  });
  const rows = await pgRawQueryWithSearchPathPin({
    ...options,
    text: 'SELECT * FROM balances',
  });
  expect(rows.rows).toEqual([{ id: 3, amount: 45 }]);
  expect(f.calls).toEqual([
    'INSERT INTO balances VALUES ($1,$2)',
    'SELECT * FROM balances',
  ]);
});

test('synchronous dispatch failure remains observable during transaction drain', async () => {
  const control = createPgSessionTxControl();
  const failure = new Error('dispatch failed');
  const pending = control.guard(() => {
    throw failure;
  });
  await control.closeAndDrain();
  await expect(pending).rejects.toBe(failure);
  await expect(control.guard(() => Promise.resolve(42))).rejects.toThrow(
    'already ended'
  );
});
