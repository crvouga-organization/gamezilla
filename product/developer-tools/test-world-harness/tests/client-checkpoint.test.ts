import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { present } from '@platform/assert-shared/present';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlDataDump } from '@platform/sql-client-shared/types';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineMutations } from '@platform/sync-engine-shared/tables';
import {
  createTestLocalSql,
  TEST_LOCAL_SQL_GLOBAL,
} from '@product/app-root-shared/test-local-sql';
import {
  parseSqlDataDump,
  sqlDataCheckpoint,
} from '@product/test-world-harness/sql-data-checkpoint';
import { webviewCheckpoint } from '@product/test-world-harness/webview-checkpoint';

const PEOPLE = defineTable({
  domain: 'checkpoint',
  name: 'checkpoint_people',
  columns: { name: 'text' },
});

test('a live device checkpoint restores its actual database and rolls back a bad restore', async () => {
  // regression: live-checkpoint-has-no-database-bytes
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables([PEOPLE]));
    await db.run(
      sql`INSERT INTO checkpoint_people (id, name) VALUES (${'alice'}, ${'Alice'})`
    );
    const hook = createTestLocalSql(db);
    const saved = await hook.dump();
    const data = parseSqlDataDump(JSON.parse(saved));
    const table = present(
      data.tables['checkpoint_people'],
      "data.tables['checkpoint_people']"
    );
    expect(table.rows).toHaveLength(1);
    await db.run(
      sql`UPDATE checkpoint_people SET name = ${'Changed'} WHERE id = ${'alice'}`
    );
    await hook.restore(data);
    expect(
      await db.query(sql<{ name: string }>`SELECT name FROM checkpoint_people`)
    ).toEqual([{ name: 'Alice' }]);
    const bad: SqlDataDump = {
      ...data,
      tables: {
        checkpoint_people: {
          columns: [...table.columns, 'missing_column'],
          rows: [[...present(table.rows[0], 'table.rows[0]'), 'bad']],
        },
      },
    };
    await expect(hook.restore(bad)).rejects.toThrow();
    expect(
      await db.query(sql<{ name: string }>`SELECT name FROM checkpoint_people`)
    ).toEqual([{ name: 'Alice' }]);
    const checkpoint = sqlDataCheckpoint(db);
    const bytes = await checkpoint.exportBytes();
    expect(bytes.byteLength).toBeGreaterThan(0);
    await db.run(
      sql`UPDATE checkpoint_people SET name = ${'Changed again'} WHERE id = ${'alice'}`
    );
    await checkpoint.importBytes(bytes);
    expect(
      await db.query(sql<{ name: string }>`SELECT name FROM checkpoint_people`)
    ).toEqual([{ name: 'Alice' }]);
  } finally {
    await db.disconnect();
  }
});

// regression: browser-checkpoint-pending-writes
test('a device checkpoint preserves its sixteen pending uploads', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables([syncEngineMutations]));
    const ids = Array.from({ length: 16 }, (_, i) => `pending-${i}`);
    for (const [seq, id] of ids.entries()) {
      await db.run(sql`INSERT INTO sync_engine_mutations (id, client_id, seq, name, args)
        VALUES (${id}, ${'alice'}, ${seq}, ${'savePreference'}, ${'{}'})`);
    }
    const browser = {
      [TEST_LOCAL_SQL_GLOBAL]: createTestLocalSql(db),
      localStorage: { clear() {} },
      sessionStorage: { clear() {} },
      location: { pathname: '/', search: '' },
    };
    const device = webviewCheckpoint(
      { evaluate: async (script) => runInNewContext(script, browser) },
      () => Promise.resolve()
    );
    const saved = await device.capture();
    await db.run(sql`DELETE FROM sync_engine_mutations`);
    await device.restore(saved);
    const restored = await db.query(sql<{ id: string }>`
      SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL ORDER BY seq`);
    expect(restored.map((row) => row.id)).toEqual(ids);
  } finally {
    await db.disconnect();
  }
});
