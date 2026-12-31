import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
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
