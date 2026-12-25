import { expect, test } from 'bun:test';
import { withPostgresReadBatching } from '@pkgs/sql-client-postgres-server-ts/coalesce-postgres-reads';
import {
  getSnapshotCompanion,
  type PostgresSqlClient,
  type SqlClient,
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

test('uses json_agg and spreads large-LIMIT reads evenly across lanes instead of stacking them', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'single' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 2 });
  await Promise.all([
    db.query(
      sql<{ id: string }>`SELECT id FROM auth_sessions WHERE id = ${'s'}`
    ),
    db.query(
      sql<{
        id: string;
      }>`SELECT id FROM sync_engine_topic_seq WHERE id = ${'t'}`
    ),
    db.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_puzzles WHERE rating >= ${800} LIMIT ${1501}`
    ),
    db.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_puzzles WHERE rating >= ${1200} LIMIT ${1501}`
    ),
    db.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_puzzles WHERE rating >= ${1600} LIMIT ${1501}`
    ),
    db.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_puzzles WHERE rating < ${1400} LIMIT ${101}`
    ),
  ]);
  expect(seen).toHaveLength(2);
  expect(seen.every((text) => text.includes('json_agg(_r)'))).toBe(true);
  expect(seen.some((text) => text.includes('jsonb_agg(_r)'))).toBe(false);
  const poolCounts = seen.map(
    (text) => (text.match(/FROM chess_puzzles WHERE rating >=/g) ?? []).length
  );
  expect(poolCounts.every((count) => count >= 1 && count <= 2)).toBe(true);
});

test('snapshot companion reads share one SQL statement, deduplicate companions, and return null companion on fallback', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const rowCount = (text.match(/AS _r\d+/g) ?? []).length;
    const companionCount = (text.match(/AS _c\d+/g) ?? []).length;
    const row: Record<string, unknown> = {};
    for (let i = 0; i < rowCount; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    for (let i = 0; i < companionCount; i += 1) {
      row[`_c${String(i)}`] = [{ n: 7 }];
    }
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 1 });
  const readWithCompanion = getSnapshotCompanion(db);
  expect(readWithCompanion).toBeDefined();
  if (readWithCompanion === undefined) return;

  const seqQuery = sql<{ readonly n: number }>`
    SELECT n FROM sync_engine_topic_seq WHERE id = ${'system:chess_puzzles'}
  `;
  const [first, second] = await Promise.all([
    readWithCompanion(
      sql<{
        readonly id: number;
      }>`SELECT id FROM chess_puzzles WHERE rating >= ${800}`,
      seqQuery
    ),
    readWithCompanion(
      sql<{
        readonly id: number;
      }>`SELECT id FROM chess_puzzles WHERE rating >= ${1200}`,
      seqQuery
    ),
  ]);
  expect(seen).toHaveLength(1);
  expect(seen[0]?.match(/_c\d+ AS MATERIALIZED/g) ?? []).toHaveLength(1);
  expect(first).toEqual({ rows: [{ id: 0 }], companion: [{ n: 7 }] });
  expect(second).toEqual({ rows: [{ id: 1 }], companion: [{ n: 7 }] });

  const fallbackClient = createMockPgClient(async (text) => {
    if (text.startsWith('WITH _b0 AS MATERIALIZED')) {
      throw new Error('combined failed');
    }
    return [{ id: 99 }];
  });
  const fallbackDb = withPostgresReadBatching(fallbackClient, { lanes: 1 });
  const fallbackRead = getSnapshotCompanion(fallbackDb);
  expect(fallbackRead).toBeDefined();
  if (fallbackRead === undefined) return;
  const fallbackRes = await fallbackRead(
    sql<{ readonly id: number }>`SELECT id FROM chess_puzzles`,
    seqQuery
  );
  expect(fallbackRes).toEqual({ rows: [{ id: 99 }], companion: null });
});
