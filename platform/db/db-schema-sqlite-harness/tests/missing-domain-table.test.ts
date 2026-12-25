import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';

// regression: quoridor-startup-missing-spaces-users
test('a membership table removed before index creation is reconciled again', async () => {
  const client = SqlClientImplBunSqlite.openMemory();
  await client.connect();
  const schema = registerTables([
    defineTable({
      domain: 'spaces',
      name: 'spaces_users',
      columns: { user_id: 'text' },
      indexes: ['user_id'],
    }),
  ]);
  let removed = false;
  const transaction = client.transaction.bind(client);
  client.transaction = (fn) =>
    transaction((tx) => {
      const run = tx.run.bind(tx);
      tx.run = async (query) => {
        if (!removed && query.sql.startsWith('CREATE INDEX')) {
          removed = true;
          await run(sql`DROP TABLE spaces_users`);
        }
        return run(query);
      };
      return fn(tx);
    });
  try {
    await reconcileSqliteSchema(client, schema);
    expect(removed).toBe(true);
    expect(
      await client.query(
        sql<{ user_id: string }>`SELECT user_id FROM spaces_users`
      )
    ).toEqual([]);
    const indexes = await client.query(
      sql<{
        name: string;
      }>`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'spaces_users' AND sql IS NOT NULL`
    );
    expect(indexes).toHaveLength(1);
  } finally {
    await client.disconnect();
  }
});
