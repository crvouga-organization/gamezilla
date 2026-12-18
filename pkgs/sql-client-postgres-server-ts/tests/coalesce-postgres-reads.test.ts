import { expect, test } from 'bun:test';
import {
  isCoalescableRead,
  withPostgresReadBatching,
} from '@pkgs/sql-client-postgres-server-ts/coalesce-postgres-reads';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import {
  attachRequestReadScope,
  createRequestReadScope,
  getRequestReadScope,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql, { raw } from '@pkgs/sql-root-shared-ts/sql';

const dbScope = createPostgresDbScope('public');

function isDateValue(value: unknown): value is Date {
  return value instanceof Date;
}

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

test('leaves non-Postgres clients untouched', () => {
  const sqliteLike: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: (fn) => fn(sqliteLike),
  };
  expect(withPostgresReadBatching(sqliteLike)).toBe(sqliteLike);
});

test('passes small concurrent waves (<= lanes) straight through without wrapping', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    return [{ id: 'ok' }];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 5 });
  const results = await Promise.all([
    db.query(sql<{ id: string }>`SELECT id FROM a`),
    db.query(sql<{ id: string }>`SELECT id FROM b`),
    db.query(sql<{ id: string }>`SELECT id FROM c`),
  ]);
  expect(results).toEqual([[{ id: 'ok' }], [{ id: 'ok' }], [{ id: 'ok' }]]);
  expect(seen).toEqual([
    'SELECT id FROM a',
    'SELECT id FROM b',
    'SELECT id FROM c',
  ]);
});

test('coalesces a large wave across lanes into one combined statement per lane and hydrates timestamps', async () => {
  const seen: { text: string; values: readonly unknown[] }[] = [];
  const rawClient = createMockPgClient(async (text, values) => {
    seen.push({ text, values });
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) {
      row[`_r${String(i)}`] =
        i === 0
          ? [
              {
                id: 'u1',
                created_at: '2026-12-18T12:34:56.789+00:00',
                __pub_published_at: '2026-12-18T10:00:00+00:00',
                watched_until: '2026-12-18T13:00:00+00:00',
                note: '2026-12-18T12:34:56.789+00:00',
                iso_text: '2026-12-18T12:34:56.789Z',
                deleted_at: null,
              },
            ]
          : null;
    }
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, {
    lanes: 5,
    maxPerStatement: 8,
    timestampColumns: new Set(['created_at', 'deleted_at', 'watched_until']),
  });
  const results = await Promise.all(
    Array.from({ length: 28 }, (_, i) =>
      db.query(
        sql<
          Record<string, unknown>
        >`SELECT id FROM t WHERE id = ${`id-${String(i)}`}`
      )
    )
  );
  expect(seen).toHaveLength(5);
  expect(
    seen.every((entry) => entry.text.startsWith('WITH _b0 AS MATERIALIZED'))
  ).toBe(true);
  expect(seen.reduce((sum, entry) => sum + entry.values.length, 0)).toBe(28);
  const first = results[0]?.[0];
  const createdAt = first?.['created_at'];
  expect(isDateValue(createdAt)).toBe(true);
  if (isDateValue(createdAt)) {
    expect(createdAt.toISOString()).toBe('2026-12-18T12:34:56.789Z');
  }
  const pubAt = first?.['__pub_published_at'];
  expect(isDateValue(pubAt)).toBe(true);
  if (isDateValue(pubAt)) {
    expect(pubAt.toISOString()).toBe('2026-12-18T10:00:00.000Z');
  }
  expect(isDateValue(first?.['watched_until'])).toBe(true);
  expect(first?.['note']).toBe('2026-12-18T12:34:56.789+00:00');
  expect(first?.['iso_text']).toBe('2026-12-18T12:34:56.789Z');
  expect(first?.['deleted_at']).toBeNull();
  expect(results[1]).toEqual([]);
});

test('falls back to individual queries when a combined statement errors so valid siblings succeed', async () => {
  const rawClient = createMockPgClient(async (text) => {
    if (text.startsWith('WITH _b0 AS MATERIALIZED')) {
      throw new Error('column "id" specified more than once');
    }
    if (text.includes('broken_table')) {
      throw new Error('relation "broken_table" does not exist');
    }
    return [{ ok: 1 }];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 1 });
  const settled = await Promise.allSettled([
    db.query(sql<{ ok: number }>`SELECT 1 AS ok FROM good_a`),
    db.query(sql<{ ok: number }>`SELECT 1 AS ok FROM broken_table`),
    db.query(sql<{ ok: number }>`SELECT 1 AS ok FROM good_b`),
  ]);
  expect(settled[0]).toEqual({ status: 'fulfilled', value: [{ ok: 1 }] });
  expect(settled[1]?.status).toBe('rejected');
  expect(settled[2]).toEqual({ status: 'fulfilled', value: [{ ok: 1 }] });
});

test('rejects writes, locking reads, and commented SQL from coalescing and preserves RequestReadScope', () => {
  expect(isCoalescableRead(sql`SELECT id FROM games`)).toBe(true);
  expect(isCoalescableRead(sql`WITH cte AS (SELECT 1) SELECT * FROM cte`)).toBe(
    true
  );
  expect(
    isCoalescableRead(sql`INSERT INTO games VALUES (1) RETURNING id`)
  ).toBe(false);
  expect(isCoalescableRead(raw('SELECT id FROM games FOR UPDATE'))).toBe(false);
  expect(isCoalescableRead(sql`SELECT id FROM games /* comment */`)).toBe(
    false
  );
  expect(isCoalescableRead(sql`SELECT id FROM games -- comment`)).toBe(false);

  const scope = createRequestReadScope();
  const base = attachRequestReadScope(
    createMockPgClient(async () => []),
    scope
  );
  const wrapped = withPostgresReadBatching(base);
  expect(getRequestReadScope(wrapped)).toBe(scope);
});
