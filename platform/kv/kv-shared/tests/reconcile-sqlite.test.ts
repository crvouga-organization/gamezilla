import { expect, test } from 'bun:test';
import { reconcileKvSqlite } from '@platform/kv-shared/reconcile-sqlite';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';

async function inPreparedDatabase(
  check: (db: SqlClient) => Promise<void>
): Promise<void> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileKvSqlite(db);
    await check(db);
  } finally {
    await db.disconnect();
  }
}

function saveTheme(db: SqlClient, id: string, value: string) {
  return db.run(sql<void>`
    INSERT INTO kv (id, key, value) VALUES (${id}, ${'theme'}, ${value})
  `);
}

test('saved entries survive preparing the same database again', () =>
  inPreparedDatabase(async (db) => {
    await saveTheme(db, 'first', '"dark"');
    await reconcileKvSqlite(db);
    expect(
      await db.query(
        sql<{ key: string; value: string }>`SELECT key, value FROM kv`
      )
    ).toEqual([{ key: 'theme', value: '"dark"' }]);
  }));

test('a key holds one entry', () =>
  inPreparedDatabase(async (db) => {
    await saveTheme(db, 'first', '"dark"');
    await expect(saveTheme(db, 'second', '"light"')).rejects.toThrow('UNIQUE');
  }));
