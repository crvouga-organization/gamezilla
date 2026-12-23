import { expect, test } from 'bun:test';
import { createEmulatesPostgresSqlClient } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import { openConcurrentPostgres } from '@pkgs/sql-client-root-harness-ts/open-concurrent-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { dumpData, loadData } from '@pkgs/sql-client-root-shared-ts/port';
import sql from '@pkgs/sql-root-shared-ts/sql';

test('portable JSON array cells are bound as JSON rather than native SQL arrays', async () => {
  // regression: postgres-checkpoint-json-array
  await using pg = await openConcurrentPostgres('pool');
  await pg.db.run(
    sql`CREATE TABLE choices (id text PRIMARY KEY, choices jsonb NOT NULL)`
  );
  await loadData(pg.db, {
    version: 1,
    tables: {
      choices: {
        columns: ['id', 'choices'],
        rows: [['alice', ['e2e4', 'e7e5']]],
      },
    },
  });
  const rows = await pg.db.query<{ choices: unknown }>(
    sql`SELECT choices FROM choices`
  );
  expect(rows).toEqual([{ choices: ['e2e4', 'e7e5'] }]);
});

const DOCUMENTS = [
  { email: 'ada@people.test', tags: ['a', 'b'] },
  ['e2e4', 'e7e5'],
  'plain text',
  '42',
  42,
  true,
];

async function expectDocumentsToSurvive(db: SqlClient): Promise<void> {
  await db.run(
    sql`CREATE TABLE documents (id int PRIMARY KEY, document jsonb, note text)`
  );
  for (const [id, document] of DOCUMENTS.entries())
    await db.run(
      sql`INSERT INTO documents VALUES (${id}, ${JSON.stringify(document)}, '{}')`
    );
  await db.run(sql`INSERT INTO documents VALUES (99, NULL, NULL)`);
  const read = () =>
    db.query<Record<string, unknown>>(
      sql`SELECT id, document::text AS document, note FROM documents ORDER BY id`
    );
  const before = await read();
  const dump = await dumpData(db);
  expect(dump.tables['documents']?.rows.map((row) => row[1])).toEqual([
    ...DOCUMENTS,
    null,
  ]);
  await loadData(db, dump);
  expect(await read()).toEqual(before);
}

test('JSON survives a dump and a restore when the driver parses it', async () => {
  await using pg = await openConcurrentPostgres('pool');
  await expectDocumentsToSurvive(pg.db);
});

test('JSON survives a dump and a restore when the database hands it out as text', async () => {
  const { sqlClient } = createEmulatesPostgresSqlClient();
  await expectDocumentsToSurvive(sqlClient);
  await sqlClient.disconnect();
});
