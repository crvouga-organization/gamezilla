import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { unsafe } from '@platform/sql-shared/sql';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';

const EPOCH = 13;

const TABLES_WITH_UNIQUE_INDEX = [
  'sync_engine_scope_meta',
  'sync_engine_push_applied',
  'sync_engine_optimistic_peer_rows',
] as const;

async function dropUniqueIndexes(db: SqlClient, table: string): Promise<void> {
  await db.run(
    unsafe(`CREATE TABLE "${table}_copy" AS SELECT * FROM "${table}"`)
  );
  await db.run(unsafe(`DROP TABLE "${table}"`));
  await db.run(unsafe(`ALTER TABLE "${table}_copy" RENAME TO "${table}"`));
}

async function uniqueIndexCount(db: SqlClient, table: string): Promise<number> {
  const rows = await db.query(
    unsafe<{ unique: number; origin: string }>(`PRAGMA index_list("${table}")`)
  );
  return rows.filter((row) => Number(row.unique) === 1 && row.origin === 'c')
    .length;
}

// regression: local-cache-tables-missing-unique-indexes
test('a device whose cache tables lack their unique indexes boots and rebuilds them', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await migrateLocalSchema(db, exampleLocalSchema, { schemaEpoch: EPOCH });
    for (const table of TABLES_WITH_UNIQUE_INDEX) {
      await dropUniqueIndexes(db, table);
      expect(await uniqueIndexCount(db, table)).toBe(0);
    }
    const replay = await migrateLocalSchema(db, exampleLocalSchema, {
      schemaEpoch: EPOCH,
    });
    expect(replay).toBe(true);
    for (const table of TABLES_WITH_UNIQUE_INDEX) {
      expect(await uniqueIndexCount(db, table)).toBe(1);
    }
  } finally {
    await db.disconnect();
  }
});

async function triggerCount(db: SqlClient): Promise<number> {
  const rows = await db.query(
    unsafe<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'trigger'"
    )
  );
  return rows.length;
}

test('a device whose cache table carries a trigger rebuilds that table instead of refusing to boot', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await migrateLocalSchema(db, exampleLocalSchema, { schemaEpoch: EPOCH });
    await db.run(
      unsafe(
        'CREATE TRIGGER foreign_wipe AFTER INSERT ON sync_engine_scope_meta BEGIN DELETE FROM sync_engine_scope_meta; END'
      )
    );
    const replay = await migrateLocalSchema(db, exampleLocalSchema, {
      schemaEpoch: EPOCH,
    });
    expect(replay).toBe(true);
    expect(await triggerCount(db)).toBe(0);
    expect(await uniqueIndexCount(db, 'sync_engine_scope_meta')).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('a device whose durable table carries a trigger is refused, and the table and trigger stay', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await migrateLocalSchema(db, exampleLocalSchema, { schemaEpoch: EPOCH });
    await db.run(
      unsafe(
        'CREATE TRIGGER foreign_wipe AFTER INSERT ON sync_engine_mutations BEGIN SELECT 1; END'
      )
    );
    await expect(
      migrateLocalSchema(db, exampleLocalSchema, { schemaEpoch: EPOCH })
    ).rejects.toThrow(
      'sync_engine_mutations.foreign_wipe: a trigger changes or rejects rows'
    );
    expect(await triggerCount(db)).toBe(1);
  } finally {
    await db.disconnect();
  }
});
