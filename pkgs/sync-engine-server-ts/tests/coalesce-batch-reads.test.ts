import { expect, test } from 'bun:test';
import {
  markSupportsCoalescedJsonReads,
  type PostgresSqlClient,
  type SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import {
  attachRequestReadScope,
  getRequestReadScope,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  type BatchReadSchema,
  withCoalescedBatchReads,
} from '@pkgs/sync-engine-server-ts/coalesce-batch-reads';

type Row = Record<string, unknown>;

const SCHEMA: BatchReadSchema = {
  items: {
    id: 'text',
    owner_id: 'text',
    label: 'text',
    count: 'integer',
    active: 'boolean',
    meta: 'json',
    created_at: 'timestamp',
    deleted_at: 'timestamp',
  },
  notes: {
    id: 'text',
    owner_id: 'text',
    body: 'text',
    created_at: 'timestamp',
    deleted_at: 'timestamp',
  },
  blobs: {
    id: 'text',
    payload: 'blob',
    created_at: 'timestamp',
    deleted_at: 'timestamp',
  },
};

function createFakePgClient(
  handler: (text: string, values: readonly unknown[]) => Row[]
): {
  readonly db: PostgresSqlClient;
  readonly statements: string[];
} {
  const statements: string[] = [];
  const query = async <T extends Row>(q: {
    readonly sql: string;
    readonly values: readonly unknown[];
  }): Promise<T[]> => {
    statements.push(q.sql);
    const out: T[] = [];
    for (const row of handler(q.sql, q.values)) {
      Reflect.set(out, out.length, row);
    }
    return out;
  };
  const db: PostgresSqlClient = markSupportsCoalescedJsonReads({
    dbScope: createPostgresDbScope('public'),
    connect: async () => undefined,
    disconnect: async () => undefined,
    query,
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: async (fn) => fn(db),
  });
  return { db, statements };
}

test('passes through non-Postgres clients without coalescing', async () => {
  const statements: string[] = [];
  const sqliteDb: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async (q) => {
      statements.push(q.sql);
      return [];
    },
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: async (fn) => fn(sqliteDb),
  };
  const wrapped = withCoalescedBatchReads(sqliteDb, { schema: SCHEMA });
  expect(wrapped).toBe(sqliteDb);
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      wrapped.query(sql<Row>`SELECT id FROM items WHERE owner_id = ${`u${i}`}`)
    )
  );
  expect(statements).toHaveLength(10);
});

test('dispatches reads directly without json_agg when wave fits within targetLanes', async () => {
  const { db, statements } = createFakePgClient(() => []);
  const wrapped = withCoalescedBatchReads(db, {
    schema: SCHEMA,
    targetLanes: 5,
  });
  await Promise.all(
    Array.from({ length: 4 }, (_, i) =>
      wrapped.query(
        sql<Row>`SELECT id, created_at FROM items WHERE owner_id = ${`u${i}`} LIMIT 10`
      )
    )
  );
  expect(statements).toHaveLength(4);
  for (const text of statements) {
    expect(text).not.toContain('json_agg');
  }
});

test('coalesces a 25-read wave across 5 lanes into 5 combined statements and restores only timestamp columns', async () => {
  const { db, statements } = createFakePgClient((text) => {
    if (!text.includes('json_agg')) return [];
    const matches = text.match(/\bAS _b\d+\b/g) ?? [];
    const row: Row = {};
    for (let i = 0; i < matches.length; i += 1) {
      row[`_b${i}`] = [
        {
          id: `row-${i}`,
          label: '2026-12-18T12:00:00.000+00:00',
          created_at: '2026-12-18T12:00:00.123456+00:00',
          deleted_at: null,
        },
      ];
    }
    return [row];
  });

  const scoped = attachRequestReadScope(db);
  const wrapped = withCoalescedBatchReads(scoped, {
    schema: SCHEMA,
    targetLanes: 5,
    maxPerQuery: 8,
  });
  expect(getRequestReadScope(wrapped)).toBe(getRequestReadScope(scoped));

  const results = await Promise.all(
    Array.from({ length: 25 }, (_, i) =>
      wrapped.query(
        sql<Row>`SELECT id, label, created_at, deleted_at FROM items WHERE owner_id = ${`u${i}`} LIMIT 10`
      )
    )
  );

  expect(statements).toHaveLength(5);
  for (const text of statements) {
    expect(text).toContain('json_agg(_r)');
  }
  const first = results[0]?.[0];
  expect(first).toBeDefined();
  const createdAt = first?.['created_at'];
  expect(createdAt instanceof Date).toBe(true);
  if (createdAt instanceof Date) {
    expect(createdAt.toISOString()).toBe('2026-12-18T12:00:00.123Z');
  }
  expect(first?.['label']).toBe('2026-12-18T12:00:00.000+00:00');
  expect(first?.['deleted_at']).toBeNull();
});

test('skips coalescing for unsupported column types, aliased timestamps, and unknown tables', async () => {
  const { db, statements } = createFakePgClient(() => []);
  const wrapped = withCoalescedBatchReads(db, {
    schema: SCHEMA,
    targetLanes: 1,
  });

  await Promise.all([
    wrapped.query(sql<Row>`SELECT id, payload FROM blobs WHERE id = ${'b1'}`),
    wrapped.query(
      sql<Row>`SELECT id, created_at AS __aliased_ts FROM items WHERE id = ${'i1'}`
    ),
    wrapped.query(sql<Row>`SELECT id FROM unknown_table WHERE id = ${'u1'}`),
    wrapped.query(
      sql<Row>`SELECT * FROM items JOIN notes ON notes.owner_id = items.owner_id`
    ),
  ]);

  expect(statements).toHaveLength(4);
  for (const text of statements) {
    expect(text).not.toContain('json_agg');
  }
});

test('falls back to individual queries on combined statement error so valid reads still resolve', async () => {
  const { db, statements } = createFakePgClient((text, values) => {
    if (text.includes('json_agg')) {
      throw new Error('simulated combined error');
    }
    if (values[0] === 'bad') {
      throw new Error('individual failure');
    }
    return [{ id: String(values[0]) }];
  });

  const wrapped = withCoalescedBatchReads(db, {
    schema: SCHEMA,
    targetLanes: 1,
  });

  const settled = await Promise.allSettled([
    wrapped.query(sql<Row>`SELECT id FROM items WHERE owner_id = ${'good-1'}`),
    wrapped.query(sql<Row>`SELECT id FROM items WHERE owner_id = ${'bad'}`),
    wrapped.query(sql<Row>`SELECT id FROM items WHERE owner_id = ${'good-2'}`),
  ]);

  expect(statements[0]).toContain('json_agg');
  expect(settled[0]).toEqual({
    status: 'fulfilled',
    value: [{ id: 'good-1' }],
  });
  expect(settled[1]?.status).toBe('rejected');
  expect(settled[2]).toEqual({
    status: 'fulfilled',
    value: [{ id: 'good-2' }],
  });
});
