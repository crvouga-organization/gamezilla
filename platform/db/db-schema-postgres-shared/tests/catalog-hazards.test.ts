import { describe, expect, test } from 'bun:test';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createRecordingPostgresClient } from '@platform/db-schema-shared/fake-sql-client';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql } from '@platform/sql-shared/sql';
import { notesCatalogRows, scriptedRows } from './notes-database';

const WIDER_NOTES = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: { body: 'text', slug: 'text', pinned: 'boolean' },
  }),
]);

type Row = Record<string, unknown>;

function notesClient(change: (sql: string, rows: Row[]) => Row[]) {
  return createRecordingPostgresClient(createPostgresDbScope('public'), {
    async query<T extends Row>(q: Sql<T>) {
      const rows = notesCatalogRows(q.sql, []);
      return scriptedRows<T>(rows === null ? [] : change(q.sql, rows));
    },
  });
}

function withRelation(kind: string, name: string | null) {
  return (sql: string, rows: Row[]): Row[] =>
    sql.includes("'table' AS kind")
      ? [...rows, { kind, table_name: 'notes', name }]
      : rows;
}

function withBodyDefault(_sql: string, rows: Row[]): Row[] {
  return rows.map((row) =>
    row['column_name'] === 'body'
      ? { ...row, column_default: "'x'::text" }
      : row
  );
}

function schemaWrites(client: ReturnType<typeof notesClient>): string[] {
  return client.runCalls
    .map((call) => call.sql)
    .filter((sql) =>
      /^(ALTER|UPDATE|CREATE (TABLE|INDEX|UNIQUE)|DROP)/.test(sql)
    );
}

const REFUSED: readonly (readonly [string, string | null, RegExp])[] = [
  ['trigger', 'audit', /notes\.audit: a trigger changes or rejects rows/],
  ['check', 'body_short', /notes\.body_short: a CHECK constraint/],
  ['foreign_key', 'notes_owner', /notes\.notes_owner: a foreign key/],
  ['exclusion', 'no_overlap', /notes\.no_overlap: an exclusion constraint/],
  ['generated', 'slug', /notes\.slug: a generated column/],
  ['identity', 'slug', /notes\.slug: an identity column/],
  ['collation', 'body', /notes\.body: a column collation/],
  ['row_security', null, /notes: row level security/],
  ['rule', 'redirect', /notes\.redirect: a rewrite rule/],
];

describe('postgres refuses a table shape it did not create', () => {
  for (const [kind, name, refusal] of REFUSED) {
    test(`${kind} on a declared table is refused before any statement runs`, async () => {
      const client = notesClient(withRelation(kind, name));
      await expect(
        postgres(WIDER_NOTES, client, { indexPhase: 'skip' }).reconcile()
      ).rejects.toThrow(refusal);
      expect(schemaWrites(client)).toEqual([]);
    });
  }

  test('a default on a column reconcile does not repair is refused', async () => {
    const client = notesClient(withBodyDefault);
    await expect(
      postgres(WIDER_NOTES, client, { indexPhase: 'skip' }).reconcile()
    ).rejects.toThrow(/notes\.body: a column default/);
    expect(schemaWrites(client)).toEqual([]);
  });

  test('a relation kind the reader does not know is refused, not ignored', async () => {
    const client = notesClient(withRelation('policy', 'tenants'));
    await expect(
      postgres(WIDER_NOTES, client, { indexPhase: 'skip' }).reconcile()
    ).rejects.toThrow("unknown relation kind 'policy'");
    expect(schemaWrites(client)).toEqual([]);
  });
});

describe('postgres commits only a database that reached the declared tables', () => {
  test('a column the database never added fails the transaction and no index is built', async () => {
    const client = notesClient((_sql, rows) => rows);
    await expect(postgres(WIDER_NOTES, client).reconcile()).rejects.toThrow(
      'refused to commit: the database still needs add_column on notes'
    );
    expect(schemaWrites(client)).toEqual([
      'ALTER TABLE notes ADD COLUMN pinned boolean',
    ]);
  });
});
