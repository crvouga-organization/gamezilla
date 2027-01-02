import { expect, test } from 'bun:test';
import { withPostgresTransactionBatching } from '@platform/sql-client-postgres-server/batch-postgres-tx';
import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

async function openDb() {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 17 });
  await db.connect();
  await db.run(sql`CREATE TABLE games (
    id TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    white_id TEXT,
    black_id TEXT,
    red_id TEXT,
    blue_id TEXT,
    red_rating TEXT,
    blue_rating TEXT,
    reason TEXT,
    meta JSONB
  )`);
  await db.run(sql`CREATE TABLE other (id TEXT PRIMARY KEY, label TEXT)`);
  return db;
}

function measureBytes(db: SqlClient) {
  let bytes = 0;
  const wrapped: SqlClient = {
    ...('dbScope' in db && db.dbScope !== undefined
      ? { dbScope: db.dbScope }
      : {}),
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => db.prepare(q),
    query: async (q) => {
      const rows = await db.query(q);
      bytes += JSON.stringify(rows).length;
      return rows;
    },
    run: (q) => db.run(q),
    transaction: (fn, mode) => db.transaction(fn, mode),
  };
  return {
    db: wrapped,
    take: () => {
      const out = bytes;
      bytes = 0;
      return out;
    },
  };
}

const GAME_COLS = new Map<string, readonly string[]>([
  [
    'games',
    [
      'id',
      'created_at',
      'updated_at',
      'deleted_at',
      'white_id',
      'black_id',
      'red_id',
      'blue_id',
      'red_rating',
      'blue_rating',
      'reason',
      'meta',
    ],
  ],
]);

test('top-level null stripping on RETURNING * and SELECT * restores exact null columns and preserves nested JSONB nulls', async () => {
  const raw = await openDb();
  const stamp = '2026-12-14T12:00:00.000Z';
  const nested = { innerNull: null, ok: true };
  try {
    const metered = measureBytes(raw);
    const plain = withPostgresTransactionBatching(metered.db, {
      inTransaction: true,
    });
    const stripped = withPostgresTransactionBatching(metered.db, {
      inTransaction: true,
      tableColumns: GAME_COLS,
    });

    const [plainInserted] = await Promise.all([
      plain.query(sql<Record<string, unknown>>`
        INSERT INTO games (id, created_at, updated_at, white_id, black_id, meta)
        VALUES (${'g1'}, ${stamp}, ${stamp}, ${'alice'}, ${'bob'}, ${JSON.stringify(nested)})
        RETURNING *
      `),
      plain.run(sql`INSERT INTO other (id, label) VALUES (${'o1'}, ${'x'})`),
    ]);
    const plainBytes = metered.take();

    const [strippedInserted] = await Promise.all([
      stripped.query(sql<Record<string, unknown>>`
        INSERT INTO games (id, created_at, updated_at, white_id, black_id, meta)
        VALUES (${'g2'}, ${stamp}, ${stamp}, ${'alice'}, ${'bob'}, ${JSON.stringify(nested)})
        RETURNING *
      `),
      stripped.run(sql`INSERT INTO other (id, label) VALUES (${'o2'}, ${'y'})`),
    ]);
    const strippedBytes = metered.take();

    expect(strippedBytes).toBeLessThan(plainBytes - 60);
    expect(strippedInserted[0]).toEqual({
      ...plainInserted[0],
      id: 'g2',
    });
    expect(strippedInserted[0]?.['red_id']).toBeNull();
    expect(strippedInserted[0]?.['meta']).toEqual({
      innerNull: null,
      ok: true,
    });

    const [selectedPlain] = await Promise.all([
      plain.query(
        sql<Record<string, unknown>>`SELECT * FROM games WHERE id = ${'g2'}`
      ),
      plain.query(
        sql<Record<string, unknown>>`SELECT id FROM other WHERE id = ${'o2'}`
      ),
    ]);
    const selectPlainBytes = metered.take();

    const [selectedStripped] = await Promise.all([
      stripped.query(
        sql<Record<string, unknown>>`SELECT * FROM games WHERE id = ${'g2'}`
      ),
      stripped.query(
        sql<Record<string, unknown>>`SELECT id FROM other WHERE id = ${'o2'}`
      ),
    ]);
    const selectStrippedBytes = metered.take();

    expect(selectStrippedBytes).toBeLessThan(selectPlainBytes - 60);
    expect(selectedStripped).toEqual(selectedPlain);
  } finally {
    await raw.disconnect();
  }
});

test('columnar multi-row encoding in withPostgresReadBatching hydrates exact rows with fewer bytes', async () => {
  const raw = await openDb();
  const stamp = '2026-12-14T12:00:00.000Z';
  try {
    for (let i = 0; i < 8; i += 1) {
      await raw.run(sql`
        INSERT INTO games (id, created_at, updated_at, white_id, black_id, meta)
        VALUES (${`g-${String(i)}`}, ${stamp}, ${stamp}, ${'alice'}, ${'bob'}, ${JSON.stringify({ n: i, empty: null })})
      `);
    }
    const metered = measureBytes(raw);
    const batched = withPostgresReadBatching(metered.db, { lanes: 1 });
    const [games, others] = await Promise.all([
      batched.query(
        sql<Record<string, unknown>>`SELECT * FROM games ORDER BY id ASC`
      ),
      batched.query(sql<Record<string, unknown>>`SELECT id FROM other`),
    ]);
    const columnarBytes = metered.take();

    const direct = await raw.query(
      sql<Record<string, unknown>>`SELECT * FROM games ORDER BY id ASC`
    );
    const directBytes = JSON.stringify(direct).length;

    expect(others).toEqual([]);
    expect(games).toHaveLength(8);
    for (let i = 0; i < 8; i += 1) {
      expect(games[i]?.['id']).toBe(`g-${String(i)}`);
      expect(games[i]?.['red_id']).toBeNull();
      expect(games[i]?.['created_at']).toBe(stamp);
      expect(games[i]?.['meta']).toEqual({ n: i, empty: null });
    }
    expect(columnarBytes).toBeLessThan(directBytes * 0.7);
  } finally {
    await raw.disconnect();
  }
});

test('coalesced transaction CASE expressions keep matching json types (no jsonb/json mismatch)', async () => {
  const raw = await openDb();
  const executedSql: string[] = [];
  const spyDb: SqlClient = {
    ...('dbScope' in raw && raw.dbScope !== undefined
      ? { dbScope: raw.dbScope }
      : {}),
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    prepare: (q) => raw.prepare(q),
    query: (q) => {
      executedSql.push(q.sql);
      return raw.query(q);
    },
    run: (q) => raw.run(q),
    transaction: (fn, mode) => raw.transaction(fn, mode),
  };
  try {
    const batched = withPostgresTransactionBatching(spyDb, {
      inTransaction: true,
    });
    const [inserted, readBack] = await Promise.all([
      batched.query(sql<{ readonly id: string; readonly label: string | null }>`
        INSERT INTO other (id, label)
        VALUES (${'o1'}, ${'a'}), (${'o2'}, ${null})
        RETURNING id, label
      `),
      batched.query(sql<{ readonly id: string }>`SELECT id FROM games`),
    ]);
    expect(inserted).toEqual([
      { id: 'o1', label: 'a' },
      { id: 'o2', label: null },
    ]);
    expect(readBack).toEqual([]);
    const combined = executedSql.find((text) =>
      text.includes('json_build_object')
    );
    expect(combined).toBeDefined();
    expect(combined).not.toContain('jsonb_agg');
    expect(combined).toContain('json_agg(_r)');
  } finally {
    await raw.disconnect();
  }
});
