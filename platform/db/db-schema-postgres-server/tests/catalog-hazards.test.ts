import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { raw } from '@platform/sql-shared/sql';

function notes(columns: Record<string, 'text'>) {
  return registerTables([
    defineTable({ domain: 'notes', name: 'notes', columns }),
  ]);
}

const FOREIGN_COLUMNS: readonly (readonly [string, string, RegExp])[] = [
  [
    'a generated column',
    'ALTER TABLE notes ADD COLUMN extra text GENERATED ALWAYS AS (body) STORED',
    /notes\.extra: a generated column/,
  ],
  [
    'a column collation',
    'ALTER TABLE notes ADD COLUMN extra text COLLATE "C"',
    /notes\.extra: a column collation/,
  ],
];

for (const [what, statement, refusal] of FOREIGN_COLUMNS) {
  test(`${what} read from the catalog is refused and no column is added`, async () => {
    const { sqlClient, close } = await createEmulatesPostgresTestClient();
    try {
      await postgres(notes({ body: 'text' }), sqlClient).reconcile();
      await sqlClient.run(raw(statement));
      await expect(
        postgres(
          notes({ body: 'text', extra: 'text', later: 'text' }),
          sqlClient
        ).reconcile()
      ).rejects.toThrow(refusal);
      const columns = await sqlClient.query(
        raw<{ column_name: string }>(
          "SELECT column_name FROM information_schema.columns WHERE table_name = 'notes'"
        )
      );
      expect(columns.map((row) => row.column_name)).not.toContain('later');
    } finally {
      await close();
    }
  });
}

function indexedNotes(columns: Record<string, 'text'>) {
  return registerTables([
    defineTable({ domain: 'notes', name: 'notes', columns, indexes: ['body'] }),
  ]);
}

const BODY_INDEX = indexFingerprintName('notes', ['body'], false);

const FOREIGN_SHAPES: readonly (readonly [string, string, RegExp])[] = [
  [
    'a column default',
    "ALTER TABLE notes ADD COLUMN extra text DEFAULT 'filled'",
    /notes(\.extra)?: a column default fills in values no application wrote/,
  ],
  [
    'a CHECK constraint',
    "ALTER TABLE notes ADD COLUMN extra text CHECK (extra <> 'no')",
    /a CHECK constraint can reject rows a supported application writes/,
  ],
  [
    'a foreign key',
    'ALTER TABLE notes ADD COLUMN extra text REFERENCES notes (id)',
    /a foreign key can reject a write/,
  ],
  [
    'a plain index name that enforces uniqueness',
    `CREATE UNIQUE INDEX ${BODY_INDEX} ON notes (body)`,
    /carries a plain index name but enforces uniqueness/,
  ],
  [
    'a plain index name on other columns',
    `CREATE INDEX ${BODY_INDEX} ON notes (extra)`,
    /does not have the definition its name stands for/,
  ],
];

async function hasLaterColumn(client: SqlClient): Promise<boolean> {
  try {
    await client.query(raw<{ later: string }>('SELECT later FROM notes'));
    return true;
  } catch {
    return false;
  }
}

async function seedForeignShape(
  client: SqlClient,
  statement: string
): Promise<void> {
  await client.run(raw("INSERT INTO notes (id, body) VALUES ('n1', 'kept')"));
  if (statement.includes('INDEX')) {
    await client.run(raw('ALTER TABLE notes ADD COLUMN extra text'));
    await client.run(raw(`DROP INDEX ${BODY_INDEX}`));
  }
  await client.run(raw(statement));
}

for (const [what, statement, refusal] of FOREIGN_SHAPES) {
  test(`${what} that reconcile did not create is refused, and nothing is changed`, async () => {
    const { sqlClient, close } = await createEmulatesPostgresTestClient();
    const declared = indexedNotes({
      body: 'text',
      extra: 'text',
      later: 'text',
    });
    try {
      await postgres(indexedNotes({ body: 'text' }), sqlClient).reconcile();
      await seedForeignShape(sqlClient, statement);
      await expect(postgres(declared, sqlClient).reconcile()).rejects.toThrow(
        refusal
      );
      await expect(postgres(declared, sqlClient).reconcile()).rejects.toThrow(
        refusal
      );
      expect(
        await sqlClient.query(
          raw<{ id: string; body: string }>('SELECT id, body FROM notes')
        )
      ).toEqual([{ id: 'n1', body: 'kept' }]);
      expect(await hasLaterColumn(sqlClient)).toBe(false);
    } finally {
      await close();
    }
  });
}
