import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { raw } from '@platform/sql-shared/sql';
import type { DbSchemaContractFactory } from './contract-suite';
import { defineTable } from './define-table';
import { indexFingerprintName } from './index-fingerprint';
import { registerTables } from './register-tables';

function notes(columns: Record<string, 'text'>) {
  return registerTables([
    defineTable({
      domain: 'notes',
      name: 'notes',
      columns,
      indexes: ['body'],
    }),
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

async function storedNotes(client: SqlClient): Promise<unknown[]> {
  return client.query(
    raw<{ id: string; body: string }>('SELECT id, body FROM notes ORDER BY id')
  );
}

async function hasLaterColumn(client: SqlClient): Promise<boolean> {
  try {
    await client.query(raw<{ later: string }>('SELECT later FROM notes'));
    return true;
  } catch {
    return false;
  }
}

export function registerCatalogHazardTests(
  factory: DbSchemaContractFactory
): void {
  for (const [what, statement, refusal] of FOREIGN_SHAPES) {
    test(`${what} that reconcile did not create is refused, and nothing is changed`, async () => {
      const { client, reconcile, close } = await factory.open();
      try {
        const declared = notes({ body: 'text', extra: 'text', later: 'text' });
        await reconcile(notes({ body: 'text' }));
        await client.run(
          raw("INSERT INTO notes (id, body) VALUES ('n1', 'kept')")
        );
        if (statement.includes('INDEX')) {
          await client.run(raw('ALTER TABLE notes ADD COLUMN extra text'));
          await client.run(raw(`DROP INDEX ${BODY_INDEX}`));
        }
        await client.run(raw(statement));
        await expect(reconcile(declared)).rejects.toThrow(refusal);
        await expect(reconcile(declared)).rejects.toThrow(refusal);
        expect(await storedNotes(client)).toEqual([{ id: 'n1', body: 'kept' }]);
        expect(await hasLaterColumn(client)).toBe(false);
      } finally {
        await close();
      }
    });
  }
}
