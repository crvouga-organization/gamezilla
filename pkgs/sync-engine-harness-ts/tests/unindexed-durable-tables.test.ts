import { expect, test } from 'bun:test';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { unsafe } from '@pkgs/sql-root-shared-ts/sql';
import { migrateLocalSchema } from '@pkgs/sync-engine-client-ts/local-schema-migrate';
import { exampleLocalSchema } from '@pkgs/sync-engine-harness-ts/local-schema';

const EPOCH = 13;

async function uniqueIndexNames(
  db: SqlClient,
  table: string
): Promise<readonly string[]> {
  const rows = await db.query(
    unsafe<{ name: string; unique: number; origin: string }>(
      `PRAGMA index_list("${table}")`
    )
  );
  return rows
    .filter((row) => Number(row.unique) === 1 && row.origin === 'c')
    .map((row) => row.name);
}

async function dropUniqueIndexes(db: SqlClient, table: string): Promise<void> {
  for (const name of await uniqueIndexNames(db, table)) {
    await db.run(unsafe(`DROP INDEX "${name}"`));
  }
}

async function insertDelivery(
  db: SqlClient,
  id: string,
  updatedAt: number,
  processedAt: number | null
): Promise<void> {
  await db.run(
    unsafe(
      `INSERT INTO outbox_deliveries (id, event_id, consumer_id, attempts, created_at, updated_at, processed_at)
       VALUES ('${id}', 'event-1', 'consumer-1', 1, 1, ${updatedAt}, ${processedAt ?? 'NULL'})`
    )
  );
}

// regression: local-durable-tables-missing-unique-indexes
test('a device whose durable tables lack their unique indexes boots, keeps its rows and restores the indexes', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await migrateLocalSchema(db, exampleLocalSchema, { schemaEpoch: EPOCH });
    const durable = ['outbox_deliveries', 'sync_engine_staged_blobs'];
    for (const table of durable) {
      await dropUniqueIndexes(db, table);
      expect(await uniqueIndexNames(db, table)).toEqual([]);
    }
    await insertDelivery(db, 'stale', 1, null);
    await insertDelivery(db, 'latest', 5, 5);
    await insertDelivery(db, 'older', 3, null);

    await migrateLocalSchema(db, exampleLocalSchema, { schemaEpoch: EPOCH });

    for (const table of durable) {
      expect(await uniqueIndexNames(db, table)).toHaveLength(1);
    }
    const kept = await db.query(
      unsafe<{ id: string }>('SELECT id FROM outbox_deliveries')
    );
    expect(kept.map((row) => row.id)).toEqual(['latest']);
    await migrateLocalSchema(db, exampleLocalSchema, { schemaEpoch: EPOCH });
  } finally {
    await db.disconnect();
  }
});
