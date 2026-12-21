// @sql-vendor-ok

import { present } from '@pkgs/assert-root-shared-ts/present';
import { pgTypeToToken } from '@pkgs/db-schema-root-shared-ts/type-map';
import type {
  IntrospectedCatalog,
  IntrospectedIndex,
  IntrospectedTable,
  ReadonlyDeclaredSchema,
} from '@pkgs/db-schema-root-shared-ts/types';
import type { PostgresSqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { quotePgIdent } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { join, raw } from '@pkgs/sql-root-shared-ts/sql';

export type CatalogReader = Pick<PostgresSqlClient, 'query' | 'dbScope'>;

type ColumnRow = {
  table_name: string;
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: string;
  column_default: string | null;
};

type IntrospectedColumnOf = IntrospectedTable['columns'][number];

async function readPrimaryKeySet(
  client: CatalogReader,
  schemaName: string,
  declaredSet: ReadonlySet<string>
): Promise<ReadonlySet<string>> {
  if (declaredSet.size === 0) return new Set();
  const pkRows = await client.query<{
    table_name: string;
    column_name: string;
  }>(sql`
    SELECT t.relname AS table_name, a.attname AS column_name
    FROM pg_constraint con
    JOIN pg_class t ON t.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a
      ON a.attrelid = t.oid
     AND a.attnum = ANY(con.conkey)
    WHERE n.nspname = ${schemaName}
      AND con.contype = 'p'
      AND t.relname IN (${join([...declaredSet])})
      AND a.attnum > 0
      AND NOT a.attisdropped
  `);
  return new Set(pkRows.map((r) => `${r.table_name}.${r.column_name}`));
}

function toIntrospectedColumn(
  row: ColumnRow,
  pkSet: ReadonlySet<string>
): IntrospectedColumnOf {
  const token = pgTypeToToken(row.udt_name, row.data_type);
  return {
    name: row.column_name,
    type: token ?? row.udt_name,
    physical: row.udt_name,
    nullable: row.is_nullable === 'YES',
    isPrimaryKey: pkSet.has(`${row.table_name}.${row.column_name}`),
    columnDefault: row.column_default,
  };
}

function groupDeclaredColumns(
  colRows: readonly ColumnRow[],
  declaredSet: ReadonlySet<string>,
  pkSet: ReadonlySet<string>
): Map<string, IntrospectedColumnOf[]> {
  const byTable = new Map<string, IntrospectedColumnOf[]>();
  for (const row of colRows) {
    if (!declaredSet.has(row.table_name)) continue;
    const cols = byTable.get(row.table_name) ?? [];
    cols.push(toIntrospectedColumn(row, pkSet));
    byTable.set(row.table_name, cols);
  }
  return byTable;
}

async function readDeclaredPostgresTables(
  client: CatalogReader,
  schemaName: string,
  declaredSet: ReadonlySet<string>
): Promise<Map<string, IntrospectedTable>> {
  const tables = new Map<string, IntrospectedTable>();
  if (declaredSet.size === 0) return tables;

  const colRows = await client.query<ColumnRow>(sql`
    SELECT
      c.relname AS table_name,
      a.attname AS column_name,
      format_type(a.atttypid, a.atttypmod) AS data_type,
      t.typname AS udt_name,
      CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END AS is_nullable,
      pg_get_expr(ad.adbin, ad.adrelid) AS column_default
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_attrdef ad
      ON ad.adrelid = a.attrelid
     AND ad.adnum = a.attnum
    WHERE n.nspname = ${schemaName}
      AND c.relkind IN ('r', 'p')
      AND c.relname IN (${join([...declaredSet])})
      AND a.attnum > 0
      AND NOT a.attisdropped
    ORDER BY c.relname, a.attnum
  `);

  const pkSet = await readPrimaryKeySet(client, schemaName, declaredSet);
  for (const [name, columns] of groupDeclaredColumns(
    colRows,
    declaredSet,
    pkSet
  )) {
    tables.set(name, { name, columns });
  }
  return tables;
}

async function readInvalidIndexNames(
  client: CatalogReader,
  schemaName: string,
  declaredSet: ReadonlySet<string>
): Promise<ReadonlySet<string>> {
  if (declaredSet.size === 0) return new Set();
  const rows = await client.query<{ name: string }>(sql`
    SELECT c.relname AS name
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND t.relname IN (${join([...declaredSet])})
      AND NOT i.indisvalid
  `);
  return new Set(rows.map((r) => r.name));
}

async function readPostgresIndexes(
  client: CatalogReader,
  schemaName: string,
  declaredSet: ReadonlySet<string>
): Promise<IntrospectedIndex[]> {
  if (declaredSet.size === 0) return [];
  const indexRows = await client.query<{
    indexname: string;
    tablename: string;
    indexdef: string;
  }>(sql`
    SELECT indexname, tablename, indexdef
    FROM pg_indexes
    WHERE schemaname = ${schemaName}
      AND tablename IN (${join([...declaredSet])})
  `);
  const invalid = await readInvalidIndexNames(client, schemaName, declaredSet);

  const indexes: IntrospectedIndex[] = [];
  for (const row of indexRows) {
    if (!declaredSet.has(row.tablename)) continue;
    const match = /\(([^)]+)\)\s*(?:WHERE.*)?$/.exec(row.indexdef);
    const columns = match
      ? present(match[1], 'match[1]')
          .split(',')
          .map((c) => c.trim().replace(/^"|"$/g, ''))
      : [];
    indexes.push({
      name: row.indexname,
      table: row.tablename,
      columns,
      fullUniqueKey: /^CREATE UNIQUE INDEX [^()]+ USING btree \([^()]+\)$/.test(
        row.indexdef
      ),
      ...(invalid.has(row.indexname) ? { invalid: true } : {}),
    });
  }
  return indexes;
}

export async function readPostgresCatalogForTables(
  client: CatalogReader,
  tableNames: readonly string[]
): Promise<IntrospectedCatalog> {
  const schemaName = client.dbScope.schema;
  const declaredSet = new Set(tableNames);

  const allTables = await client.query<{ table_name: string }>(sql`
    SELECT c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND c.relkind = 'r'
  `);
  const allTableNames = new Set(allTables.map((r) => r.table_name));

  const tables = await readDeclaredPostgresTables(
    client,
    schemaName,
    declaredSet
  );
  const indexes = await readPostgresIndexes(client, schemaName, declaredSet);

  return { tables, indexes, allTableNames };
}

export async function readPostgresCatalog(
  client: CatalogReader,
  declared: ReadonlyDeclaredSchema
): Promise<IntrospectedCatalog> {
  return readPostgresCatalogForTables(client, Object.keys(declared.tables));
}

export function sliceCatalogForSchema(
  full: IntrospectedCatalog,
  declared: ReadonlyDeclaredSchema
): IntrospectedCatalog {
  const declaredSet = new Set(Object.keys(declared.tables));
  const tables = new Map<string, IntrospectedTable>();
  for (const name of declaredSet) {
    const existing = full.tables.get(name);
    if (existing !== undefined) tables.set(name, existing);
  }
  const indexes = full.indexes.filter((ix) => declaredSet.has(ix.table));
  return { tables, indexes, allTableNames: full.allTableNames };
}

export function createSchemaSql(schemaName: string): Sql<unknown> {
  return raw(`CREATE SCHEMA IF NOT EXISTS ${quotePgIdent(schemaName)}`);
}

export const RECONCILE_ADVISORY_LOCK_KEY = '872014001234567890';

export function reconcileIsolationSql(): Sql<unknown> {
  return raw('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
}

export function reconcileLockSql(): Sql<Record<string, unknown>> {
  return sql`SELECT pg_advisory_xact_lock(${RECONCILE_ADVISORY_LOCK_KEY}::bigint) AS locked`;
}
