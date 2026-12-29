import { assert } from '@platform/assert-shared/singleton';
import {
  adaptEmulatesPostgresAsPool,
  SqlClientImplEmulatesPostgres,
} from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { Pool } from '@platform/sql-client-postgres-shared/pg-types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  createPostgresDbScope,
  type PostgresDbScope,
  quotePgIdent,
} from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';

export type Database = SqlClientImplEmulatesPostgres['rawDb'];
export type Image = ReturnType<Database['snapshot']>;
export type Now = () => number;

const scopes = new WeakMap<Database, PostgresDbScope>();

export function scopeOf(database: Database): PostgresDbScope {
  const known = scopes.get(database) ?? createPostgresDbScope('public');
  scopes.set(database, known);
  return known;
}

type Migrate = (args: {
  readonly sqlClient: SqlClient;
  readonly pool: Pool;
  readonly now: Now;
}) => Promise<void>;

export async function emptyDatabase(
  migrate: Migrate,
  now: Now
): Promise<Database> {
  const sqlClient = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    now: () => new Date(now()),
    dbScope: createPostgresDbScope('public'),
  });
  await sqlClient.connect();
  await migrate({
    sqlClient,
    pool: adaptEmulatesPostgresAsPool(() => sqlClient.rawDb),
    now,
  });
  await sqlClient.run(sql`DROP EXTENSION IF EXISTS pg_stat_statements`);
  return sqlClient.rawDb;
}

export function copyOf(image: Image, now: Now): Database {
  return image.openWithClock(() => new Date(now()));
}

export type Row = Readonly<Record<string, unknown>>;
export type Table = ReadonlyMap<string, Row>;
export const REFUSALS = 'sync_engine_write_rejections';
export type Contents = ReadonlyMap<string, Table>;

const wholeTable = (table: string): string =>
  `SELECT * FROM ${quotePgIdent(table)}`;

type Prepared = ReturnType<Database['prepare']>;
const readersByDb = new WeakMap<Database, Map<string, Prepared>>();

function readerOf(database: Database, table: string): Prepared {
  let cached = readersByDb.get(database);
  if (cached === undefined) {
    cached = new Map();
    readersByDb.set(database, cached);
  }
  let statement = cached.get(table);
  if (statement === undefined) {
    statement = database.prepare(wholeTable(table));
    cached.set(table, statement);
  }
  return statement;
}

export function rowsOf(database: Database, table: string): Table {
  const rows = readerOf(database, table).all<Row>();
  const result = new Map<string, Row>();
  for (const row of rows) {
    const id = row['id'];
    assert.nonEmptyString(id, `${table} has a row without an id`);
    result.set(String(id), row);
  }
  return result;
}

export type Columns = ReadonlyMap<string, readonly string[]>;

export function columnsOf(database: Database): Columns {
  const { text } = sql`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' ORDER BY table_name, column_name`;
  const columns = database.query<{ table_name: string; column_name: string }>(
    text
  );
  return new Map(
    [...Map.groupBy(columns, ({ table_name }) => table_name)].map(
      ([table, named]) => [table, named.map(({ column_name }) => column_name)]
    )
  );
}

export function contentsOf(
  database: Database,
  tables: Iterable<string>
): Contents {
  return new Map([...tables].map((table) => [table, rowsOf(database, table)]));
}

export type Trace = { readonly place: string; readonly text: string };

export type Change = {
  readonly table: string;
  readonly id: string;
  readonly before: Row | null;
  readonly after: Row | null;
};

export function plain(value: unknown): string {
  if (typeof value === 'string') return value.toWellFormed();
  if (typeof value === 'bigint') return value.toString();
  return JSON.stringify(value) ?? '';
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date)
    return Object.is(a.getTime(), b.getTime());
  if (
    (typeof a === 'number' && typeof b === 'number') ||
    (typeof a === 'boolean' && typeof b === 'boolean')
  )
    return Object.is(a, b);
  return plain(a) === plain(b);
}

function isSame(one: Row, other: Row): boolean {
  for (const column of Object.keys(one))
    if (!sameValue(one[column], other[column])) return false;
  return true;
}

function changesIn(
  table: string,
  before: Table,
  after: Table
): readonly Change[] {
  const changes: Change[] = [];
  for (const [id, row] of after) {
    const old = before.get(id) ?? null;
    if (old === null || !isSame(old, row))
      changes.push({ table, id, before: old, after: row });
  }
  for (const [id, row] of before)
    if (!after.has(id)) changes.push({ table, id, before: row, after: null });
  return changes;
}

const NO_ROWS: Table = new Map();

export function changesBetween(
  before: Contents,
  after: Contents
): readonly Change[] {
  const changes: Change[] = [];
  for (const [table, rows] of after) {
    const earlier = before.get(table) ?? NO_ROWS;
    if (earlier !== rows) changes.push(...changesIn(table, earlier, rows));
  }
  return changes;
}
