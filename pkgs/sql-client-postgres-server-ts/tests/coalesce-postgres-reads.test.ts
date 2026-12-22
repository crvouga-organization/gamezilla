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
import sql, { join, raw } from '@pkgs/sql-root-shared-ts/sql';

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

test('coalesces reads separated by authorize and prepareQuery microtask hops into one wave', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'direct' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 5 });

  const authorizeReads = [
    db.query(sql<{ id: number }>`SELECT id FROM client_config`),
    db.query(sql<{ id: number }>`SELECT id FROM profile_privacy_settings`),
  ];
  const entityReads = Promise.resolve()
    .then(() => Promise.resolve())
    .then(() =>
      Promise.all(
        Array.from({ length: 18 }, (_, i) =>
          db.query(
            sql<{
              id: number;
            }>`SELECT id FROM entities WHERE id = ${String(i)}`
          )
        )
      )
    );

  const [authRows, entityRows] = await Promise.all([
    Promise.all(authorizeReads),
    entityReads,
  ]);
  expect(authRows).toHaveLength(2);
  expect(entityRows).toHaveLength(18);
  expect(seen).toHaveLength(5);
  expect(
    seen.every((text) => text.startsWith('WITH _b0 AS MATERIALIZED'))
  ).toBe(true);
});

test('coalesces a follow-up wave into available lanes while earlier statements are still in flight', async () => {
  const seen: string[] = [];
  const releaseBlockers: (() => void)[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    if (text.includes('FROM slow_lane')) {
      await new Promise<void>((resolve) => {
        releaseBlockers.push(resolve);
      });
      return [{ id: 'slow' }];
    }
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'fast' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 5 });

  const slowWave = Promise.all(
    Array.from({ length: 4 }, (_, i) =>
      db.query(sql<{ id: string }>`SELECT id FROM slow_lane WHERE k = ${i}`)
    )
  );
  for (let tick = 0; tick < 20 && releaseBlockers.length < 4; tick += 1) {
    await Promise.resolve();
  }
  expect(seen).toHaveLength(4);

  const followUp = await Promise.all(
    Array.from({ length: 7 }, (_, i) =>
      db.query(sql<{ id: number }>`SELECT id FROM wave_two WHERE k = ${i}`)
    )
  );
  expect(followUp).toHaveLength(7);
  expect(seen).toHaveLength(5);
  expect(seen[4]?.startsWith('WITH _b0 AS MATERIALIZED')).toBe(true);

  for (const release of releaseBlockers) release();
  await slowWave;
});

test('write barrier flushes queued reads synchronously before executing run without double-dispatch', async () => {
  const order: string[] = [];
  const base = createMockPgClient(async (text) => {
    order.push(`query:${text}`);
    return [{ id: 'r1' }];
  });
  const rawClient: PostgresSqlClient = {
    ...base,
    run: async (q) => {
      order.push(`run:${q.sql}`);
      return { changes: 1, lastInsertRowid: 0 };
    },
  };
  const db = withPostgresReadBatching(rawClient, { lanes: 5 });

  const readPromise = db.query(sql<{ id: string }>`SELECT id FROM items`);
  await db.run(sql`UPDATE items SET id = ${'x'}`);
  await readPromise;
  for (let i = 0; i < 10; i += 1) await Promise.resolve();

  expect(order).toEqual([
    'query:SELECT id FROM items',
    'run:UPDATE items SET id = ?',
  ]);
});

test('keeps deeper resolved-promise microtask chains inside the same 5-lane wave', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'direct' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 5 });

  async function afterTicks(ticks: number): Promise<void> {
    for (let i = 0; i < ticks; i += 1) await Promise.resolve();
  }

  const fastReads = Array.from({ length: 14 }, (_, i) =>
    db.query(sql<{ id: number }>`SELECT id FROM fast_items WHERE id = ${i}`)
  );
  const midReads = afterTicks(5).then(() =>
    Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        db.query(sql<{ id: number }>`SELECT id FROM mid_items WHERE id = ${i}`)
      )
    )
  );
  const deeperReads = afterTicks(12).then(() =>
    Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        db.query(
          sql<{ id: number }>`SELECT id FROM authorized_items WHERE id = ${i}`
        )
      )
    )
  );

  const [fastRows, midRows, deeperRows] = await Promise.all([
    Promise.all(fastReads),
    midReads,
    deeperReads,
  ]);
  expect(fastRows).toHaveLength(14);
  expect(midRows).toHaveLength(4);
  expect(deeperRows).toHaveLength(5);
  expect(seen).toHaveLength(5);
  expect(
    seen.every((text) => text.startsWith('WITH _b0 AS MATERIALIZED'))
  ).toBe(true);
});

test('dispatches large bulk-parameter queries directly instead of wrapping them into jsonb_agg statements', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'bulk' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 1 });
  const ids = Array.from({ length: 80 }, (_, i) => `rev-${String(i)}`);
  const manyValues = sql<{
    id: string;
  }>`SELECT id FROM revisions WHERE id IN (${join(ids)})`;

  expect(isCoalescableRead(manyValues)).toBe(false);

  const [bulkResult, smallA, smallB] = await Promise.all([
    db.query(manyValues),
    db.query(sql<{ id: number }>`SELECT id FROM small_a`),
    db.query(sql<{ id: number }>`SELECT id FROM small_b`),
  ]);

  expect(bulkResult).toEqual([{ id: 'bulk' }]);
  expect(smallA).toEqual([{ id: 0 }]);
  expect(smallB).toEqual([{ id: 1 }]);
  expect(seen).toHaveLength(2);
  expect(seen[0]).toContain('FROM revisions WHERE id IN');
  expect(seen[0]).not.toContain('WITH _b0 AS MATERIALIZED');
  expect(seen[1]?.startsWith('WITH _b0 AS MATERIALIZED')).toBe(true);
});

test('spreads heavy CTE and window queries across separate lanes instead of stacking them on lane 0', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'direct' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });
  const db = withPostgresReadBatching(rawClient, { lanes: 5 });

  const heavyA = sql<{ id: number }>`
    WITH ranked AS (
      SELECT id, ROW_NUMBER() OVER (PARTITION BY p ORDER BY id DESC) AS rn FROM heavy_a
    )
    SELECT id FROM ranked WHERE rn = 1
  `;
  const heavyB = sql<{ id: number }>`
    WITH friends AS (
      SELECT user_high AS id FROM f WHERE user_low = ${'u1'}
      UNION
      SELECT user_low AS id FROM f WHERE user_high = ${'u1'}
    )
    SELECT s.id FROM spaces AS s INNER JOIN friends AS fr ON s.host_id = fr.id
    UNION
    SELECT s.id FROM spaces AS s INNER JOIN spaces_users AS su ON su.space_id = s.id
  `;
  const heavyC = sql<{ id: number }>`
    WITH pubs AS (
      SELECT id FROM pubs_table WHERE game_id = ${'sokoban'} ORDER BY id DESC LIMIT 32
    )
    SELECT p.id FROM pubs AS p LEFT JOIN revs AS r ON r.id = p.id
  `;
  const lights = Array.from(
    { length: 12 },
    (_, i) =>
      sql<{ id: number }>`SELECT id FROM light_t WHERE id = ${String(i)}`
  );

  const results = await Promise.all([
    db.query(heavyA),
    db.query(heavyB),
    db.query(heavyC),
    ...lights.map((q) => db.query(q)),
  ]);

  expect(results).toHaveLength(15);
  expect(seen).toHaveLength(5);
  const statementContaining = (marker: string) =>
    seen.findIndex((text) => text.includes(marker));
  const laneA = statementContaining('FROM heavy_a');
  const laneB = statementContaining('FROM spaces AS s');
  const laneC = statementContaining('FROM pubs_table');
  expect(laneA).toBeGreaterThanOrEqual(0);
  expect(laneB).toBeGreaterThanOrEqual(0);
  expect(laneC).toBeGreaterThanOrEqual(0);
  expect(new Set([laneA, laneB, laneC]).size).toBe(3);
  expect(seen[laneA]).not.toContain('WITH _b0 AS MATERIALIZED');
  expect(seen[laneB]).not.toContain('WITH _b0 AS MATERIALIZED');
});

test('balances heavy CTE reads across lanes and splits oversized heavy waves to bound single-statement weight', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'single' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });

  const makeHeavyCte = (tag: string) => {
    const pad = Array.from(
      { length: 50 },
      (_, idx) => `c${String(idx)} AS col_${tag}_${String(idx)}`
    ).join(', ');
    return sql<
      Record<string, unknown>
    >`WITH pubs AS (SELECT ${raw(pad)} FROM puzzle_content_publications WHERE game_id = ${tag}) SELECT * FROM pubs`;
  };

  const dbFive = withPostgresReadBatching(rawClient, { lanes: 5 });
  await Promise.all([
    dbFive.query(makeHeavyCte('heavy_a')),
    dbFive.query(makeHeavyCte('heavy_b')),
    dbFive.query(makeHeavyCte('heavy_c')),
    ...Array.from({ length: 12 }, (_, i) =>
      dbFive.query(sql<{ id: number }>`SELECT id FROM light WHERE k = ${i}`)
    ),
  ]);
  expect(seen).toHaveLength(5);
  for (const statement of seen) {
    const heavyMatches = statement.match(/col_heavy_[abc]_0/g) ?? [];
    expect(heavyMatches.length).toBeLessThanOrEqual(1);
  }

  seen.length = 0;
  const dbOne = withPostgresReadBatching(rawClient, { lanes: 1 });
  const results = await Promise.all(
    Array.from({ length: 11 }, (_, i) =>
      dbOne.query(makeHeavyCte(`batch_${String(i)}`))
    )
  );
  expect(results).toHaveLength(11);
  expect(seen.length).toBeGreaterThanOrEqual(3);
  for (const statement of seen) {
    const count = (statement.match(/AS _r\d+/g) ?? []).length;
    expect(count).toBeLessThanOrEqual(5);
  }
});

test('discounts CAST(NULL AS ...) projection padding so UNION ALL bundles do not spill past available lanes', async () => {
  const seen: string[] = [];
  const rawClient = createMockPgClient(async (text) => {
    seen.push(text);
    const count = (text.match(/AS _r\d+/g) ?? []).length;
    if (count === 0) return [{ id: 'single' }];
    const row: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) row[`_r${String(i)}`] = [{ id: i }];
    return [row];
  });
  const nullPadding = Array.from(
    { length: 45 },
    (_, idx) => `CAST(NULL AS TEXT) AS c${String(idx)}`
  ).join(', ');
  const bundleQuery = (tag: string) =>
    sql<Record<string, unknown>>`
      WITH sel AS (SELECT id FROM items WHERE tag = ${tag})
      SELECT id, ${raw(nullPadding)} FROM sel
      UNION ALL
      SELECT id, ${raw(nullPadding)} FROM sel
    `;
  const db = withPostgresReadBatching(rawClient, { lanes: 3 });
  const results = await Promise.all(
    Array.from({ length: 9 }, (_, idx) =>
      db.query(bundleQuery(`b${String(idx)}`))
    )
  );
  expect(results).toHaveLength(9);
  expect(seen).toHaveLength(3);
});
