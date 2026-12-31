import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import sql, {
  ident,
  join,
  raw,
  type SqlFragment,
} from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { MAX_BOUND_VALUES } from '@platform/sql-shared/sql-limits';
import { rowToDumpValues, toBindValue } from './cell-codec';
import type { PostgresSqlClient, SqlClient } from './interface';
import { quotePgIdent } from './postgres-db-scope';
import type {
  SqlDataDump,
  SqlDataDumpOptions,
  SqlDumpValue,
  SqlTableDump,
} from './types';
import { SQL_DATA_DUMP_VERSION, validatedTableNames } from './types';

export async function listPostgresUserTables(
  client: PostgresSqlClient
): Promise<readonly string[]> {
  const schema = client.dbScope.schema;
  const rows = await client.query<{ name: string }>(sql`
    SELECT table_name AS name
    FROM information_schema.tables
    WHERE table_schema = ${schema}
      AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  return rows.map((r) => r.name);
}

type TableColumn = { readonly name: string; readonly json: boolean };

function isJsonType(dataType: string): boolean {
  return dataType === 'json' || dataType === 'jsonb';
}

async function postgresTableColumns(
  client: SqlClient,
  schema: string,
  table: string
): Promise<readonly TableColumn[]> {
  const info = await client.query<{ column_name: string; data_type: string }>(
    sql`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = ${schema} AND table_name = ${table}
    ORDER BY ordinal_position
  `
  );
  return info.map((column) => ({
    name: column.column_name,
    json: isJsonType(column.data_type),
  }));
}

function selectedCell({ name, json }: TableColumn): SqlFragment {
  const cell = quotePgIdent(name);
  return raw(json ? `CAST(${cell} AS text) AS ${cell}` : cell);
}

function parsedJson(value: unknown): unknown {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function postgresRowValues(
  columns: readonly TableColumn[],
  row: Record<string, unknown>
): readonly SqlDumpValue[] {
  const byLower = new Map<string, unknown>();
  for (const [key, value] of Object.entries(row)) {
    byLower.set(key.toLowerCase(), value);
  }
  return rowToDumpValues(
    columns.map(({ name }) => name),
    Object.fromEntries(
      columns.map(({ name, json }) => {
        const value = byLower.get(name.toLowerCase()) ?? null;
        return [name, json ? parsedJson(value) : value];
      })
    )
  );
}

async function dumpPostgresTable(
  client: PostgresSqlClient,
  table: string
): Promise<SqlTableDump> {
  const { schema } = client.dbScope;
  const columns = await postgresTableColumns(client, schema, table);
  const rows = await client.query<Record<string, unknown>>(
    sql`SELECT ${join(columns.map(selectedCell))} FROM ${ident(table)}`
  );
  return {
    columns: columns.map(({ name }) => name),
    rows: rows.map((row) => postgresRowValues(columns, row)),
  };
}

export async function dumpPostgresData(
  client: PostgresSqlClient,
  opts?: SqlDataDumpOptions
): Promise<SqlDataDump> {
  const allTables = await listPostgresUserTables(client);
  const tables =
    opts?.tables !== undefined
      ? opts.tables.filter((t) => allTables.includes(t))
      : allTables;
  const out: Record<string, SqlTableDump> = {};
  for (const table of tables) {
    out[table] = await dumpPostgresTable(client, table);
  }
  return { version: SQL_DATA_DUMP_VERSION, tables: out };
}

export async function loadPostgresData(
  client: PostgresSqlClient,
  dump: SqlDataDump
): Promise<void> {
  if (dump.version !== SQL_DATA_DUMP_VERSION) {
    throw new Error(
      `loadPostgresData: unsupported dump version ${String(dump.version)}`
    );
  }
  const schema = client.dbScope.schema;
  const tableNames = validatedTableNames(dump);
  if (tableNames.length === 0) return;

  const insertOrder = await postgresInsertOrder(client, tableNames);

  const quoted = tableNames.map(
    (t) => `${quotePgIdent(schema)}.${quotePgIdent(t)}`
  );
  await client.transaction(async (tx) => {
    await tx.run(raw(`TRUNCATE TABLE ${quoted.join(', ')} RESTART IDENTITY`));
    for (const table of insertOrder) {
      await insertTableDump(
        tx,
        schema,
        table,
        present(dump.tables[table], 'table dump')
      );
    }
  });
}

async function postgresInsertOrder(
  client: PostgresSqlClient,
  tableNames: readonly string[]
): Promise<readonly string[]> {
  const schema = client.dbScope.schema;
  const edges = await client.query<{
    child_table: string;
    parent_table: string;
  }>(sql`
    SELECT
      child.relname AS child_table,
      parent.relname AS parent_table
    FROM pg_constraint AS con
    JOIN pg_class AS child ON child.oid = con.conrelid
    JOIN pg_namespace AS nsp ON nsp.oid = child.relnamespace
    JOIN pg_class AS parent ON parent.oid = con.confrelid
    WHERE con.contype = 'f'
      AND nsp.nspname = ${schema}
  `);
  const mustPrecede = parentsByTable(tableNames, edges);
  const remaining = new Set(tableNames);
  const sorted: string[] = [];
  for (
    let pass = 0;
    pass < tableNames.length && remaining.size > 0;
    pass += 1
  ) {
    const ready = readyTables(remaining, mustPrecede);
    if (ready.length === 0) {
      throw new Error('loadPostgresData: cyclic foreign-key dependencies');
    }
    for (const table of ready) {
      sorted.push(table);
      remaining.delete(table);
    }
  }
  return sorted;
}

function parentsByTable(
  tableNames: readonly string[],
  edges: readonly { child_table: string; parent_table: string }[]
): Map<string, Set<string>> {
  const allowed = new Set(tableNames);
  const mustPrecede = new Map<string, Set<string>>();
  for (const table of tableNames) {
    mustPrecede.set(table, new Set());
  }
  for (const { child_table: child, parent_table: parent } of edges) {
    if (!allowed.has(child) || !allowed.has(parent) || child === parent) {
      continue;
    }
    present(mustPrecede.get(child), 'mustPrecede.get(child)').add(parent);
  }
  return mustPrecede;
}

function readyTables(
  remaining: ReadonlySet<string>,
  mustPrecede: ReadonlyMap<string, ReadonlySet<string>>
): string[] {
  return [...remaining]
    .filter((table) => {
      for (const parent of mustPrecede.get(table) ?? []) {
        if (remaining.has(parent)) return false;
      }
      return true;
    })
    .sort();
}

async function insertTableDump(
  client: SqlClient,
  schema: string,
  table: string,
  slice: SqlTableDump
): Promise<void> {
  const { columns, rows } = slice;
  const known = await postgresTableColumns(client, schema, table);
  if (rows.length === 0) {
    const names = new Set(known.map(({ name }) => name));
    if (columns.some((column) => !names.has(column)))
      throw new Error('Unknown checkpoint column for ' + table);
    return;
  }
  const jsonColumns = new Set(
    known.filter(({ json }) => json).map(({ name }) => name)
  );
  assert.positiveInteger(
    columns.length,
    'postgres table dump with rows requires at least one column'
  );
  const batchSize = Math.max(
    2,
    Math.min(200, Math.floor(MAX_BOUND_VALUES / columns.length))
  );
  const colIdents = join(columns.map((c) => raw(quotePgIdent(c))));
  await runSqlChunks(rows, batchSize, async (chunk) => {
    const values = chunk.map((row) =>
      insertRowFragment(columns, jsonColumns, row)
    );
    await client.run(
      sql`INSERT INTO ${ident(table)} (${colIdents}) VALUES ${join(values)}`
    );
  });
}

function insertRowFragment(
  columns: readonly string[],
  jsonColumns: ReadonlySet<string>,
  row: readonly SqlDumpValue[]
): SqlFragment {
  const cells = columns.map((column, i) => {
    const value = row[i];
    return sql`${jsonColumns.has(column) && value !== null ? JSON.stringify(value) : toBindValue(value)}`;
  });
  return sql`(${join(cells)})`;
}
