import { expect, test } from 'bun:test';
import { withPostgresReadBatching } from '@pkgs/sql-client-postgres-server-ts/coalesce-postgres-reads';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';

const dbScope = createPostgresDbScope('public');

function isRowOf<T extends Record<string, unknown>>(
  value: unknown
): value is T {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function createMockPgClient(
  onQuery: (
    text: string,
    values: readonly unknown[]
  ) => Promise<Record<string, unknown>[]>
): PostgresSqlClient {
  const client: PostgresSqlClient = {
    dbScope,
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async <T extends Record<string, unknown>>(
      q: Parameters<SqlClient['query']>[0]
    ) => {
      const rows = await onQuery(q.sql, q.values);
      const out: T[] = [];
      for (const row of rows) {
        if (isRowOf<T>(row)) out.push(row);
      }
      return out;
    },
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: (fn) => fn(client),
  };
  return client;
}

test('mutating query barrier flushes queued reads synchronously as one combined statement before running INSERT/UPDATE RETURNING', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count > 0) {
      const row: Record<string, unknown> = {};
      for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
      return [row];
    }
    return [{ id: 'claimed' }];
  });
  const db = withPostgresReadBatching(rawClient, {
    lanes: 1,
    fallbackIndividually: false,
  });

  const readA = db.query(sql<{ id: number }>`SELECT id FROM games`);
  const readB = db.query(sql<{ id: number }>`SELECT id FROM spaces`);
  const claim = db.query(
    sql<{
      id: string;
    }>`INSERT INTO applied (id) VALUES (${'m1'}) RETURNING id`
  );
  const [a, b, c] = await Promise.all([readA, readB, claim]);

  expect(a).toEqual([{ id: 0 }]);
  expect(b).toEqual([{ id: 1 }]);
  expect(c).toEqual([{ id: 'claimed' }]);
  expect(seen).toHaveLength(2);
  expect(seen[0]?.startsWith('WITH _b0 AS MATERIALIZED')).toBe(true);
  expect(seen[1]).toContain('INSERT INTO applied');
});

test('does not fall back individually inside transactions or on transient serialization conflicts', async () => {
  const seen: string[] = [];
  const serializationError = Object.assign(
    new Error('could not serialize access'),
    { code: '40001' }
  );
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    throw serializationError;
  });
  const db = withPostgresReadBatching(rawClient, {
    lanes: 1,
    fallbackIndividually: false,
  });

  const settled = await Promise.allSettled([
    db.query(sql<{ id: number }>`SELECT id FROM a`),
    db.query(sql<{ id: number }>`SELECT id FROM b`),
  ]);

  expect(seen).toHaveLength(1);
  expect(settled).toEqual([
    { status: 'rejected', reason: serializationError },
    { status: 'rejected', reason: serializationError },
  ]);
});

test('rejects malformed combined rows directly when fallbackIndividually is false', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    return [];
  });
  const db = withPostgresReadBatching(rawClient, {
    lanes: 1,
    fallbackIndividually: false,
  });

  const settled = await Promise.allSettled([
    db.query(sql<{ id: number }>`SELECT id FROM a`),
    db.query(sql<{ id: number }>`SELECT id FROM b`),
  ]);

  expect(seen).toHaveLength(1);
  expect(settled.every((entry) => entry.status === 'rejected')).toBe(true);
});
