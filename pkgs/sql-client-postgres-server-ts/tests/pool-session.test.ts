import { expect, test } from 'bun:test';
import { adaptPgClientAsPool } from '@pkgs/sql-client-postgres-server-ts/connect';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';

test('request pool checkouts preserve the owner and serialize pinned statements', async () => {
  const calls: string[] = [];
  const query = async (text: string) => {
    calls.push(text);
    return { rowCount: 0 };
  };
  const owner = {
    query,
    connect: async () => Promise.resolve(),
    end: async () => Promise.resolve(),
  };
  const pool = adaptPgClientAsPool(
    owner,
    createPostgresDbScope('matches'),
    'postgresql://db-pooler.local/app'
  );
  const lease = await pool.connect();
  expect(owner.query).toBe(query);
  await Promise.all([lease.query('SELECT 1'), pool.query('SELECT 2')]);
  expect(calls).toEqual([
    'BEGIN',
    'SET LOCAL search_path TO "matches"',
    'SELECT 1',
    'COMMIT',
    'BEGIN',
    'SET LOCAL search_path TO "matches"',
    'SELECT 2',
    'COMMIT',
  ]);
  lease.release();
  await expect(lease.query('SELECT 3')).rejects.toThrow('released');
  await pool.end();
  await expect(pool.query('SELECT 4')).rejects.toThrow('closed');
  await expect(pool.connect()).rejects.toThrow('closed');
  expect(calls).toHaveLength(8);
});
