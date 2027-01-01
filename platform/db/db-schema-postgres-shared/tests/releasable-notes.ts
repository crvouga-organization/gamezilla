import { defineTable } from '@platform/db-schema-shared/define-table';
import { createRecordingPostgresClient } from '@platform/db-schema-shared/fake-sql-client';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql } from '@platform/sql-shared/sql';
import { notesCatalogRows, scriptedRows } from './notes-database';

export const COPIED_NOTES = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: {
      body: 'text',
      slug: 'text',
      caption: { type: 'text', onlineFrom: 'body' },
    },
  }),
]);

type Row = Record<string, unknown>;

export function releasableNotes(
  script: {
    readonly added?: readonly (readonly [string, string])[];
    readonly tags?: Readonly<Record<string, string>>;
    readonly changeRows?: (sql: string, rows: Row[]) => Row[];
    readonly copied?: readonly number[];
  } = {}
) {
  const added = [...(script.added ?? [])];
  const tags = new Map(Object.entries(script.tags ?? {}));
  const copied = [...(script.copied ?? [])];
  const client = createRecordingPostgresClient(
    createPostgresDbScope('public'),
    {
      async query<T extends Row>({ sql }: Sql<T>) {
        const rows = (notesCatalogRows(sql, added) ?? []).map((row) => ({
          ...row,
          expansion_tag: tags.get(String(row['column_name'])) ?? null,
        }));
        return scriptedRows<T>(script.changeRows?.(sql, rows) ?? rows);
      },
      async run({ sql }) {
        const column = /^ALTER TABLE notes ADD COLUMN (\w+) (\w+)/.exec(sql);
        if (column?.[1] && column[2]) added.push([column[1], column[2]]);
        const comment = /^COMMENT ON COLUMN notes\.(\w+) IS '([^']*)'$/.exec(
          sql
        );
        if (comment?.[1] && comment[2]) tags.set(comment[1], comment[2]);
        const changes = sql.startsWith('UPDATE') ? (copied.shift() ?? 0) : 0;
        return { changes, lastInsertRowid: 0 };
      },
    }
  );
  return { client, tags };
}
