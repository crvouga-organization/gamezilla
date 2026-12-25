import { expect, spyOn, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { migrateLocalSchema } from '@pkgs/sync-engine-client-ts/local-schema-migrate';
import { exampleLocalSchema } from '@pkgs/sync-engine-harness-ts/local-schema';

test('the first install shares one transaction across all three schemas', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    const transactions = spyOn(db, 'transaction');
    const replay = await migrateLocalSchema(db, exampleLocalSchema);
    expect(replay).toBe(false);
    expect(transactions).toHaveBeenCalledTimes(1);
    await migrateLocalSchema(db, exampleLocalSchema);
    expect(transactions).toHaveBeenCalledTimes(1);
  } finally {
    await db.disconnect();
  }
});

test('a replay marker written during the first install is honored', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    const replay = await migrateLocalSchema(db, exampleLocalSchema, {
      onLocalMigratePhase: async (phase) => {
        if (phase !== 'done') return;
        await db.run(sql`INSERT INTO sync_engine_mutations
          (id, name, args, client_id, seq, cache_replay_required)
          VALUES ('m1', 'setNote', '{}', 'device', 1, 1)`);
      },
    });
    expect(replay).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('a failed domain install rolls back the framework and outbox tables', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.run(sql`CREATE VIEW notes AS SELECT 1 AS id`);
    await expect(migrateLocalSchema(db, exampleLocalSchema)).rejects.toThrow(
      /notes/
    );
    expect(
      await db.query(sql<{ name: string }>`SELECT name FROM sqlite_master
        WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
    ).toEqual([]);
    await db.run(sql`DROP VIEW notes`);
    await migrateLocalSchema(db, exampleLocalSchema);
    expect(await db.query(sql<{ id: string }>`SELECT id FROM notes`)).toEqual(
      []
    );
  } finally {
    await db.disconnect();
  }
});

// regression: sync-warm-boot-redundant-ddl
test.each([false, true])(
  'warm boot issues DDL only for existing retired tables (legacy=%s)',
  async (legacy) => {
    const db = SqlClientImplBunSqlite.openMemory();
    try {
      await migrateLocalSchema(db, exampleLocalSchema);
      if (legacy) await db.run(sql`CREATE TABLE _scope_meta (id TEXT)`);
      const writes = spyOn(db, 'run');
      const reads = spyOn(db, 'query');
      await migrateLocalSchema(db, exampleLocalSchema);
      const ddl = writes.mock.calls
        .map(([q]) => q.sql.trim())
        .filter((s) => /^(DROP|CREATE|ALTER|PRAGMA user_version\s*=)/i.test(s));
      expect(ddl).toHaveLength(legacy ? 1 : 0);
      if (!legacy) {
        expect(writes.mock.calls).toHaveLength(0);
        expect(reads.mock.calls.length).toBeLessThanOrEqual(4);
      }
      expect(
        await db.query(
          sql<{
            name: string;
          }>`SELECT name FROM sqlite_master WHERE name = '_scope_meta'`
        )
      ).toEqual([]);
    } finally {
      await db.disconnect();
    }
  }
);
