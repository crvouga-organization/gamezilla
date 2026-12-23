import { expect, test } from 'bun:test';
import { SqlClientImplPg } from '@pkgs/sql-client-postgres-shared-ts/impl-pg';
import { wrapPgPoolWithSearchPathPin } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-shared';
import { adaptPgQuery } from '@pkgs/sql-client-postgres-shared-ts/query-adapter';
import {
  pinAndVerifyPgSessionSchema,
  postgresRejectsStartupSearchPathOption,
  sqlBundledWithSearchPath,
  withPostgresSearchPathOption,
} from '@pkgs/sql-client-postgres-shared-ts/session-schema';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { scope, session } from './pg-session';

const pooler = 'postgresql://db-pooler.local/app';
const direct = 'postgresql://db.local/app?application_name=events';
test('poolers pin inside a transaction and direct connections keep URL options', async () => {
  expect(withPostgresSearchPathOption(pooler, scope)).toBe(pooler);
  const url = new URL(withPostgresSearchPathOption(direct, scope));
  expect(url.searchParams.get('application_name')).toBe('events');
  expect(url.searchParams.get('options')).toBe('-c search_path=billing');
  expect(postgresRejectsStartupSearchPathOption('file:///tmp/db-pooler')).toBe(
    false
  );
  expect(withPostgresSearchPathOption('bad url', scope)).toBe('bad url');
  expect(
    sqlBundledWithSearchPath(createPostgresDbScope('a"b'), 'SELECT 1')
  ).toBe('SET search_path TO "a""b"; SELECT 1');
  using f = session();
  await pinAndVerifyPgSessionSchema(f.pool, scope, pooler);
  expect(f.calls).toEqual([
    'BEGIN',
    'SET LOCAL search_path TO "billing"',
    'SELECT current_schema() AS current_schema',
    'COMMIT',
  ]);
  await pinAndVerifyPgSessionSchema(f.pool, scope, direct);
  expect(f.calls.slice(-2)).toEqual([
    'SET search_path TO "billing"',
    'SELECT current_schema() AS current_schema',
  ]);
});
test('schema drift fails before handing a connection to the caller', async () => {
  using f = session();
  await expect(
    pinAndVerifyPgSessionSchema(f.pool, createPostgresDbScope('other'), pooler)
  ).rejects.toThrow(/application schema/);
  expect(f.calls.at(-1)).toBe('ROLLBACK');
  expect(f.store.inTransaction).toBe(false);
});
test('two leases of the same physical connection wrap each statement exactly once', async () => {
  using f = session();
  const pool = wrapPgPoolWithSearchPathPin(f.pool, scope);
  const first = await pool.connect();
  await first.query({
    text: 'INSERT INTO balances VALUES ($1,$2)',
    values: [9, 875],
  });
  first.release();
  const second = await pool.connect();
  try {
    const result = await second.query(
      'SELECT amount FROM balances WHERE id=$1',
      [9]
    );
    expect(result.rows).toEqual([{ amount: 875 }]);
    expect(f.calls.filter((t) => t === 'BEGIN')).toHaveLength(2);
  } finally {
    second.release();
  }
});

test('unsupported pin requests are refused without dispatch to a raw connection', async () => {
  using f = session();
  const connection = await wrapPgPoolWithSearchPathPin(f.pool, scope).connect();
  for (const args of [
    [{ text: 'SELECT 1', values: 'bad' }],
    [{ text: 'SELECT 1', name: 'unsupported' }],
    ['SELECT 1', { unexpected: true }],
    ['SELECT 1', [], 'bad callback'],
    [{ text: 'SELECT 1', values: [] }, [4]],
    [undefined],
  ]) {
    await expect(
      Reflect.apply(connection.query, connection, args)
    ).rejects.toThrow('Unsupported pinned query');
  }
  expect(f.calls).toEqual([]);
  connection.release();
});

test('pinned callbacks see only committed results, and rollback precedes notification of failures', async () => {
  using f = session();
  const connection = await wrapPgPoolWithSearchPathPin(f.pool, scope).connect();
  const seen: unknown[] = [];
  for (const [text, values] of [
    ['INSERT INTO balances VALUES ($1,$2)', [1, 7]],
    ['INSERT INTO balances VALUES ($1,$2)', [2, -1]],
    ['SELECT amount FROM balances'],
  ] as const) {
    const done = Promise.withResolvers<undefined>();
    const callback = (err: unknown, result: unknown) => {
      seen.push([Boolean(err), result, f.store.inTransaction]);
      done.resolve(undefined);
    };
    const sent: unknown = Reflect.apply(
      connection.query,
      connection,
      values ? [text, [...values], callback] : [{ text }, callback]
    );
    await sent;
    expect(sent).toBeUndefined();
    await done.promise;
  }
  expect(seen).toEqual([
    [false, { rowCount: 1 }, false],
    [true, undefined, false],
    [false, { rows: [{ amount: 7 }], rowCount: 1 }, false],
  ]);
  connection.release();
});

test('pinning pool queries checks out a connection and leaves the driver untouched', async () => {
  using f = session();
  const { connect, query } = f.pool;
  const wrapped = wrapPgPoolWithSearchPathPin(f.pool, scope);
  await wrapped.query('SELECT 1');
  expect(f.calls.at(0)).toBe('BEGIN');
  expect(f.calls.at(-1)).toBe('COMMIT');
  expect(f.releases).toEqual([undefined]);
  expect(f.pool.connect).toBe(connect);
  const raw = await f.pool.connect();
  expect(raw.query).toBe(query);
  raw.release();
});

test('concurrent queries hold a session through commit and recover after rollback', async () => {
  using f = session();
  const lease = await wrapPgPoolWithSearchPathPin(f.pool, scope).connect();
  const writes = await Promise.allSettled(
    [7, -4, 6].map((amount, id) =>
      lease.query('INSERT INTO balances VALUES ($1,$2)', [id, amount])
    )
  );
  expect(writes.map((w) => w.status)).toEqual([
    'fulfilled',
    'rejected',
    'fulfilled',
  ]);
  expect(
    f.calls.filter((text) => ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(text))
  ).toEqual(['BEGIN', 'COMMIT', 'BEGIN', 'ROLLBACK', 'BEGIN', 'COMMIT']);
  lease.release();
  await expect(lease.query('SELECT 1')).rejects.toThrow('released');
});

test('a pooler cannot confirm a schema on an aborted transaction', async () => {
  using f = session();
  const query = async (text: string) =>
    text === 'COMMIT' ? { command: 'ROLLBACK', rows: [] } : f.pool.query(text);
  await expect(
    pinAndVerifyPgSessionSchema({ query }, scope, pooler)
  ).rejects.toThrow('aborted transaction');
  expect(f.calls.at(-1)).toBe('ROLLBACK');
});

test('pool release is deferred until pending transactions settle and forwarded once', async () => {
  using f = session();
  const pool = wrapPgPoolWithSearchPathPin(f.pool, scope);
  expect(pool.totalCount).toBe(1);
  const checkedOut = Promise.withResolvers<undefined>();
  pool.connect((error, client, done) => {
    if (error || !client) {
      checkedOut.reject(error);
      return;
    }
    const read = client.query('SELECT 1');
    done(true);
    client.release();
    if (f.releases.length) checkedOut.reject(new Error('released early'));
    void read.then(() => checkedOut.resolve(undefined), checkedOut.reject);
  });
  await checkedOut.promise;
  expect(f.calls.at(-1)).toBe('COMMIT');
  expect(f.releases).toEqual([true]);
});

test('a failed checkout reports the error and exposes no client', async () => {
  using f = session();
  const pool = wrapPgPoolWithSearchPathPin(
    {
      ...f.pool,
      connect: () => Promise.reject(new Error('offline')),
    },
    scope
  );
  const received = Promise.withResolvers<unknown>();
  pool.connect((error, client, done) => {
    done();
    received.resolve([error?.message, client]);
  });
  expect(await received.promise).toEqual(['offline', undefined]);
  expect(f.calls).toEqual([]);
});

test('default schema resolution must include public even when another schema comes first', async () => {
  const current = createPostgresDbScope('public');
  const verify = (visible: boolean) =>
    pinAndVerifyPgSessionSchema(
      {
        query: (text) =>
          new Promise((resolve) => {
            resolve({
              rows: text.includes('current_schemas(')
                ? [{ includes_public: visible }]
                : [{ current_schema: 'extensions' }],
            });
          }),
      },
      current,
      direct
    );
  await verify(true);
  await expect(verify(false)).rejects.toThrow('include public');
});

test('synchronous driver errors keep the callback and promise contracts', async () => {
  const failure = new Error('failed to dispatch');
  const query = adaptPgQuery(() => {
    throw failure;
  });
  await expect(query('SELECT 1')).rejects.toBe(failure);
  const done = Promise.withResolvers<unknown>();
  const invokeQuery: (
    text: string,
    callback: (error: Error | undefined) => void
  ) => unknown = query;
  expect(
    invokeQuery('SELECT 2', (error) => {
      done.resolve(error);
    })
  ).toBeUndefined();
  expect(await done.promise).toBe(failure);
});

test('a pool connects and checks schema through the same lease, never the unscoped pool query', async () => {
  using f = session();
  const db = new SqlClientImplPg(
    {
      ...f.pool,
      query: () => Promise.reject(new Error('unscoped pool')),
    },
    scope,
    false
  );
  await db.connect();
  expect(f.releases).toEqual([undefined]);
  expect(f.calls).toEqual([
    'SET search_path TO "billing"',
    'SELECT current_schema() AS current_schema',
  ]);
});

test('a dedicated direct session retains its verified schema outside a transaction', async () => {
  using f = session();
  await f.db.connect();
  expect(f.calls).toEqual([
    'SET search_path TO "billing"',
    'SELECT current_schema() AS current_schema',
  ]);
  expect(f.releases).toEqual([]);
});

test('a failed rollback discards a pinned checkout even when released before pending work settles', async () => {
  using f = session({ rollbackError: new Error('connection lost') });
  const lease = await wrapPgPoolWithSearchPathPin(f.pool, scope).connect();
  const first = lease.query('INSERT INTO balances VALUES (9,-1)');
  const queued = lease.query('SELECT 1');
  lease.release();
  const outcome = await Promise.allSettled([first, queued]);
  expect(outcome.map((result) => result.status)).toEqual([
    'rejected',
    'rejected',
  ]);
  expect(f.releases).toEqual([true]);
  expect(f.calls.at(-1)).toBe('ROLLBACK');
  expect(f.calls.filter((text) => text === 'BEGIN')).toHaveLength(1);
});

test('callback checkout forwards an explicit client failure without replacing it', async () => {
  using f = session();
  const pool = wrapPgPoolWithSearchPathPin(f.pool, scope);
  const failure = new Error('client must not be reused');
  const notified = Promise.withResolvers<undefined>();
  pool.connect((error, lease, done) => {
    if (!lease) {
      notified.reject(error);
      return;
    }
    done(failure);
    lease.release();
    notified.resolve(undefined);
  });
  await notified.promise;
  expect(f.releases).toEqual([failure]);
});
