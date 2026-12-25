import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createTestLocalSql } from '@product/app-root-shared/test-local-sql';

const PEOPLE = defineTable({
  domain: 'notebook',
  name: 'notebook_people',
  columns: { name: 'text' },
});

test('a live notebook batch reads its device database and rolls back the entire failed batch', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables([PEOPLE]));
    const hook = createTestLocalSql(db);
    const result = await hook.executeStatements([
      {
        kind: 'run',
        text: "INSERT INTO notebook_people (id, name) VALUES ('alice', 'Alice')",
      },
      { kind: 'query', text: 'SELECT name FROM notebook_people' },
    ]);
    expect(JSON.parse(result)).toMatchObject([
      { kind: 'changes', changes: 1 },
      { kind: 'rows', rows: [{ name: 'Alice' }] },
    ]);
    await expect(
      hook.executeStatements([
        {
          kind: 'run',
          text: "UPDATE notebook_people SET name = 'Changed' WHERE id = 'alice'",
        },
        {
          kind: 'query',
          text: 'SELECT * FROM nonexistent_investigation_table',
        },
      ])
    ).rejects.toThrow();
    const after = await hook.executeStatements([
      { kind: 'query', text: 'SELECT name FROM notebook_people' },
    ]);
    expect(JSON.parse(after)).toMatchObject([
      { kind: 'rows', rows: [{ name: 'Alice' }] },
    ]);
  } finally {
    await db.disconnect();
  }
});
