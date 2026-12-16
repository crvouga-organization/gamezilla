import { expect, test } from 'bun:test';
import { fingerprintForIndexDef } from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { unsafe } from '@pkgs/sql-root-shared-ts/sql';
import {
  getLocalSchemaTargetVersion,
  migrateLocalSchema,
} from '@pkgs/sync-engine-client-ts/local-schema-migrate';
import { exampleLocalSchema } from '@pkgs/sync-engine-harness-ts/local-schema';

const DELIVERIES_INDEX = fingerprintForIndexDef(
  ['outbox_deliveries', 'event_id', 'consumer_id'],
  true
);
const STAGED_BLOBS_INDEX = fingerprintForIndexDef(
  ['sync_engine_staged_blobs', 'blob_id'],
  true
);

async function hasIndex(db: SqlClient, name: string): Promise<boolean> {
  const rows = await db.query(
    sql<{ name: string }>`SELECT name FROM sqlite_master WHERE name = ${name}`
  );
  return rows.length === 1;
}

async function interruptFirstBoot(db: SqlClient): Promise<void> {
  await migrateLocalSchema(db, exampleLocalSchema);
  await db.run(unsafe(`DROP INDEX "${DELIVERIES_INDEX}"`));
  await db.run(unsafe(`DROP INDEX "${STAGED_BLOBS_INDEX}"`));
  await db.run(
    unsafe(`PRAGMA user_version = ${getLocalSchemaTargetVersion() + 2}`)
  );
}

test('a device whose durable tables lack their unique indexes boots and keeps one row per key', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await interruptFirstBoot(db);
    await db.run(sql`INSERT INTO outbox_deliveries (id, event_id, consumer_id)
      VALUES ('older', 'event', 'consumer'), ('newer', 'event', 'consumer'),
        ('other', 'event', 'someone-else'), ('blank-1', NULL, 'consumer'),
        ('blank-2', NULL, 'consumer')`);
    await db.run(sql`INSERT INTO sync_engine_staged_blobs (id, blob_id)
      VALUES ('first', 'photo'), ('second', 'photo')`);

    await migrateLocalSchema(db, exampleLocalSchema);

    expect(await hasIndex(db, DELIVERIES_INDEX)).toBe(true);
    expect(await hasIndex(db, STAGED_BLOBS_INDEX)).toBe(true);
    const deliveries = await db.query(
      sql<{ id: string }>`SELECT id FROM outbox_deliveries ORDER BY id`
    );
    expect(deliveries.map((row) => row.id)).toEqual([
      'blank-1',
      'blank-2',
      'newer',
      'other',
    ]);
    const blobs = await db.query(
      sql<{ id: string }>`SELECT id FROM sync_engine_staged_blobs`
    );
    expect(blobs.map((row) => row.id)).toEqual(['second']);
  } finally {
    await db.disconnect();
  }
});
