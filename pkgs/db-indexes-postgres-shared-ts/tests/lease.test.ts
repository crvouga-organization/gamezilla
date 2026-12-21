import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createPostgresPort } from '@pkgs/db-indexes-postgres-shared-ts/create-postgres-port';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';
import { createStubClient } from './pg-fixture';

function bind(value: Value) {
  if (typeof value === 'number' || typeof value === 'string') return value;
  throw new Error('unexpected lease parameter');
}

test('failed schema setup retries once on demand, then atomic renewals fence expired reconcilers', async () => {
  using store = new Database(':memory:');
  store.run(
    'CREATE TABLE db_indexes_reconcile_lease(id TEXT PRIMARY KEY,owner TEXT NOT NULL,expires_at_ms INTEGER NOT NULL)'
  );
  let attempts = 0;
  const { client } = createStubClient({ query: leaseCatalog });
  const catalog = client.query;
  client.transaction = async <T>(body: (tx: SqlClient) => Promise<T>) => {
    if (++attempts === 1) throw new Error('connection interrupted');
    return body(client);
  };
  client.query = async <T extends Record<string, unknown>>(q: Sql<T>) => {
    if (!q.sql.includes('INSERT INTO db_indexes_reconcile_lease')) {
      return catalog(q);
    }
    return store
      .query<T, (string | number)[]>(q.sql)
      .all(...q.values.map(bind));
  };
  client.run = (q) =>
    new Promise((resolve) => {
      if (q.sql.startsWith('DELETE FROM db_indexes_reconcile_lease'))
        store.query(q.sql).run(...q.values.map(bind));
      resolve({ changes: 0, lastInsertRowid: 0 });
    });
  let now = 1_700_000_000_000;
  const db = createPostgresPort(client, { clock: { now: () => now } });
  await expect(db.holdReconcileLease('first', 1000)).rejects.toThrow(
    'connection interrupted'
  );
  expect(
    await Promise.all(
      ['first', 'second'].map((owner) => db.holdReconcileLease(owner, 1000))
    )
  ).toEqual([true, false]);
  now += 990;
  expect(await db.holdReconcileLease('first', 1000)).toBe(true);
  now += 20;
  expect(await db.holdReconcileLease('second', 1000)).toBe(false);
  now += 1000;
  expect(await db.holdReconcileLease('second', 1000)).toBe(true);
  await db.releaseReconcileLease('first');
  expect(await db.holdReconcileLease('third', 1000)).toBe(false);
  await db.releaseReconcileLease('second');
  expect(await db.holdReconcileLease('third', 1000)).toBe(true);
  expect(attempts).toBe(2);
});

function leaseCatalog(text: string) {
  const table_name = 'db_indexes_reconcile_lease';
  if (text.includes('information_schema.table_constraints'))
    return [{ table_name, column_name: 'id' }];
  if (!text.includes('information_schema.columns')) return [];
  return Object.entries({
    id: 'text',
    owner: 'text',
    expires_at_ms: 'int8',
    created_at: 'timestamptz',
    updated_at: 'timestamptz',
    deleted_at: 'timestamptz',
  }).map(([column_name, udt_name]) => ({
    table_name,
    column_name,
    udt_name,
    data_type: udt_name,
    is_nullable: column_name === 'id' ? 'NO' : 'YES',
    column_default: null,
  }));
}
