import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { SqlClientImplPg } from '@platform/sql-client-postgres-shared/impl-pg';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import { openMemServerSql } from '@product/test-world-harness/sql-backend-mem';
import { sqlDataCheckpoint } from '@product/test-world-harness/sql-data-checkpoint';

test('a Postgres checkpoint retains its dialect inside a transaction', async () => {
  // regression: postgres-checkpoint-loses-transaction-scope
  const server = openMemServerSql('checkpoint', { now: () => 1000 });
  const scope = createPostgresDbScope('public');
  const db = new SqlClientImplPg(present(server.pool, 'server.pool'), scope);
  const table = defineTable({
    domain: 'checkpoint',
    name: 'checkpoint_people',
    columns: { name: 'text' },
  });
  try {
    await server.sqlClient.connect();
    await db.connect();
    await reconcilePostgresSchema(db, registerTables([table]), scope, {
      skipAdvisoryLock: true,
      indexPhase: 'inline',
    });
    await db.run(
      sql`INSERT INTO checkpoint_people (id, name) VALUES (${'alice'}, ${'Alice'})`
    );
    const checkpoint = sqlDataCheckpoint(db);
    const bytes = await checkpoint.exportBytes();
    await db.run(
      sql`UPDATE checkpoint_people SET name = ${'Changed'} WHERE id = ${'alice'}`
    );
    await checkpoint.importBytes(bytes);
    expect(
      await db.query(sql<{ name: string }>`SELECT name FROM checkpoint_people`)
    ).toEqual([{ name: 'Alice' }]);
  } finally {
    await server.disconnect();
  }
});

test('a Postgres checkpoint loads a canonical JSON array as JSON', async () => {
  const server = openMemServerSql('json-checkpoint', { now: () => 1000 });
  const scope = createPostgresDbScope('public');
  const db = new SqlClientImplPg(present(server.pool, 'server.pool'), scope);
  const table = defineTable({
    domain: 'checkpoint',
    name: 'checkpoint_choices',
    columns: { choices: 'json' },
  });
  try {
    await server.sqlClient.connect();
    await db.connect();
    await reconcilePostgresSchema(db, registerTables([table]), scope, {
      skipAdvisoryLock: true,
      indexPhase: 'inline',
    });
    const dump = {
      version: 1,
      tables: {
        checkpoint_choices: {
          columns: ['id', 'choices'],
          rows: [['alice', ['e2e4', 'e7e5']]],
        },
      },
    };
    await sqlDataCheckpoint(db).importBytes(
      new TextEncoder().encode(JSON.stringify(dump))
    );
    const rows = await db.query(
      sql<{
        first_choice: string;
        second_choice: string;
      }>`SELECT json_extract(CAST(choices AS text), '$[0]') AS first_choice, json_extract(CAST(choices AS text), '$[1]') AS second_choice FROM checkpoint_choices`
    );
    expect(rows).toEqual([{ first_choice: 'e2e4', second_choice: 'e7e5' }]);
  } finally {
    await server.disconnect();
  }
});
