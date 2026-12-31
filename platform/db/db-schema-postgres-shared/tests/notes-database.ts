import { Database } from 'bun:sqlite';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createRecordingPostgresClient } from '@platform/db-schema-shared/fake-sql-client';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql } from '@platform/sql-shared/sql';

export const NOTES = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: { body: 'text', slug: 'text' },
    indexes: ['body'],
  }),
]);

type IndexState = 'working' | 'broken' | 'being built';
type Indexes = {
  readonly set: (name: string, state: IndexState) => void;
  readonly drop: (name: string) => void;
  readonly state: (name: string) => string | null;
};

function indexesIn(db: Database): Indexes {
  return {
    set: (name, state) => {
      db.run('INSERT OR REPLACE INTO indexes VALUES (?, ?)', [name, state]);
    },
    drop: (name) => {
      db.run('DELETE FROM indexes WHERE name = ?', [name]);
    },
    state: (name) =>
      db
        .query<{ state: string }, [string]>(
          'SELECT state FROM indexes WHERE name = ?'
        )
        .get(name)?.state ?? null,
  };
}

const COLUMNS = `SELECT 'notes' AS table_name, value AS column_name,
  CASE WHEN value LIKE '%_at' THEN 'timestamptz' ELSE 'text' END AS data_type,
  CASE WHEN value LIKE '%_at' THEN 'timestamptz' ELSE 'text' END AS udt_name,
  value <> 'id' AS is_nullable, NULL AS column_default, value = 'id' AS is_primary_key
  FROM json_each('["id","created_at","updated_at","deleted_at","body","slug"]')`;
const INDEXES = `SELECT name AS indexname, 'notes' AS tablename, 0 AS indisunique,
  state = 'working' AS indisvalid, 'btree' AS access_method, 0 AS has_predicate,
  1 AS indnkeyatts, 1 AS indnatts, '["body"]' AS key_columns, 0 AS has_expr FROM indexes`;

function readCatalog<T extends Record<string, unknown>>(
  db: Database,
  { sql, values }: Sql<T>
): T[] {
  if (sql.includes('pg_stat_progress_create_index'))
    return db
      .query<T, [string]>(
        "SELECT name AS indexname FROM indexes WHERE name = ? AND state = 'broken'"
      )
      .all(String(values.at(-1)));
  if (sql.includes("'table' AS kind"))
    return db
      .query<T, []>(
        "SELECT 'table' AS kind, 'notes' AS table_name, NULL AS name"
      )
      .all();
  if (sql.includes('FROM pg_index i')) return db.query<T, []>(INDEXES).all();
  if (sql.includes('FROM pg_attribute a'))
    return db.query<T, []>(COLUMNS).all();
  return [];
}

const NOTES_COLUMNS: readonly (readonly [string, string])[] = [
  ['id', 'text'],
  ['created_at', 'timestamptz'],
  ['updated_at', 'timestamptz'],
  ['deleted_at', 'timestamptz'],
  ['body', 'text'],
  ['slug', 'text'],
];

export function notesCatalogRows(
  sql: string,
  added: readonly (readonly [string, string])[]
): Record<string, unknown>[] | null {
  if (sql.includes("'table' AS kind"))
    return [{ kind: 'table', table_name: 'notes', name: null }];
  if (sql.includes('FROM pg_index i')) return [];
  if (!sql.includes('FROM pg_attribute a')) return null;
  return [...NOTES_COLUMNS, ...added].map(([name, type]) => ({
    table_name: 'notes',
    column_name: name,
    data_type: type,
    udt_name: type,
    is_nullable: name !== 'id',
    column_default: null,
    is_primary_key: name === 'id',
  }));
}

function isRows<T extends Record<string, unknown>>(
  rows: readonly unknown[]
): rows is T[] {
  return rows.every((row) => typeof row === 'object' && row !== null);
}

export function scriptedRows<T extends Record<string, unknown>>(
  rows: readonly unknown[]
): T[] {
  if (!isRows<T>(rows)) throw new Error('scripted rows must be objects');
  return rows;
}

export type NotesScript = {
  readonly start?: Readonly<Record<string, IndexState>>;
  readonly anotherRun?: (indexes: Indexes) => void;
  readonly build?: (indexes: Indexes) => void;
  readonly drop?: (indexes: Indexes) => void;
};

export function notesDatabase({
  start = {},
  anotherRun,
  build,
  drop,
}: NotesScript) {
  const db = new Database(':memory:');
  db.run('CREATE TABLE indexes (name TEXT PRIMARY KEY, state TEXT)');
  const indexes = indexesIn(db);
  for (const [name, state] of Object.entries(start)) indexes.set(name, state);
  let anotherRunHappened = false;
  const inner: Partial<SqlClient> = {
    query: async (query) => readCatalog(db, query),
    run: async ({ sql }) => {
      const [, verb, name = ''] =
        /^(CREATE|DROP) INDEX (?:CONCURRENTLY )?IF (?:NOT )?EXISTS (\w+)/.exec(
          sql
        ) ?? [];
      if (verb === 'DROP') {
        drop?.(indexes);
        indexes.drop(name);
      }
      if (verb === 'CREATE' && build !== undefined) build(indexes);
      if (verb === 'CREATE' && indexes.state(name) === null)
        indexes.set(name, 'working');
      return { changes: 0, lastInsertRowid: 0 };
    },
    transaction: async (body) => {
      const result = await body(client);
      if (!anotherRunHappened) anotherRun?.(indexes);
      anotherRunHappened = true;
      return result;
    },
  };
  const client = createRecordingPostgresClient(
    createPostgresDbScope('public'),
    inner
  );
  const indexStatements = () =>
    client.runCalls.flatMap(({ sql }) =>
      /^(CREATE|DROP) INDEX\b/.test(sql) ? [sql.split(' ', 1)[0]] : []
    );
  return { client, indexes, indexStatements };
}
