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
  is_nullable: boolean | string | number;
  column_default: string | null;
  is_primary_key: boolean | string | number;
};

type IndexRow = {
  indexname: string;
  tablename: string;
  indisunique: boolean | string | number;
  indisvalid: boolean | string | number;
  access_method: string;
  has_predicate: boolean | string | number;
  indnkeyatts: number | string;
  indnatts: number | string;
  key_columns: readonly string[] | string | null;
  has_expr: boolean | string | number;
};

type IntrospectedColumnOf = IntrospectedTable['columns'][number];

function pgBool(value: boolean | string | number | null | undefined): boolean {
  return (
    value === true ||
    value === 't' ||
    value === 'true' ||
    value === 'YES' ||
    value === 1
  );
}

function parseJsonStringArray(
  value: readonly string[] | string | null | undefined
): string[] {
  const items: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  return Array.isArray(items)
    ? items.filter((item): item is string => typeof item === 'string')
    : [];
}

function toIntrospectedColumn(row: ColumnRow): IntrospectedColumnOf {
  const token = pgTypeToToken(row.udt_name, row.data_type);
  return {
    name: row.column_name,
    type: token ?? row.udt_name,
    physical: row.udt_name,
    nullable: pgBool(row.is_nullable),
    isPrimaryKey: pgBool(row.is_primary_key),
    columnDefault: row.column_default,
  };
}

function groupDeclaredColumns(
  colRows: readonly ColumnRow[],
  declaredSet: ReadonlySet<string>
): Map<string, IntrospectedColumnOf[]> {
  const byTable = new Map<string, IntrospectedColumnOf[]>();
  for (const row of colRows) {
    if (!declaredSet.has(row.table_name)) continue;
    const cols = byTable.get(row.table_name) ?? [];
    cols.push(toIntrospectedColumn(row));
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
      pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
      ty.typname AS udt_name,
      NOT a.attnotnull AS is_nullable,
      pg_get_expr(ad.adbin, ad.adrelid) AS column_default,
      (con.conkey IS NOT NULL AND a.attnum = ANY(con.conkey)) AS is_primary_key
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_type ty ON ty.oid = a.atttypid
    LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    LEFT JOIN pg_constraint con ON con.conrelid = c.oid AND con.contype = 'p'
    WHERE n.nspname = ${schemaName}
      AND c.relkind IN ('r', 'p')
      AND c.relname IN (${join([...declaredSet])})
      AND a.attnum > 0
      AND NOT a.attisdropped
    ORDER BY c.relname, a.attnum
  `);

  for (const [name, columns] of groupDeclaredColumns(colRows, declaredSet)) {
    tables.set(name, { name, columns });
  }
  return tables;
}

async function readPostgresIndexes(
  client: CatalogReader,
  schemaName: string,
  declaredSet: ReadonlySet<string>
): Promise<IntrospectedIndex[]> {
  if (declaredSet.size === 0) return [];
  const indexRows = await client.query<IndexRow>(sql`
    SELECT
      ic.relname AS indexname,
      t.relname AS tablename,
      i.indisunique,
      i.indisvalid,
      am.amname AS access_method,
      i.indpred IS NOT NULL AS has_predicate,
      i.indnkeyatts,
      i.indnatts,
      jsonb_agg(
        CASE WHEN k.attnum > 0 THEN a.attname ELSE pg_get_indexdef(i.indexrelid, k.ord::int, true) END
        ORDER BY k.ord
      ) FILTER (WHERE k.ord <= i.indnkeyatts) AS key_columns,
      bool_or(k.attnum = 0) AS has_expr
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_am am ON am.oid = ic.relam
    JOIN pg_namespace n ON n.oid = t.relnamespace
    CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
    LEFT JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
    WHERE n.nspname = ${schemaName}
      AND t.relname IN (${join([...declaredSet])})
    GROUP BY i.indexrelid, ic.relname, t.relname, i.indisunique, i.indisvalid, am.amname, i.indpred, i.indnkeyatts, i.indnatts
  `);

  const indexes: IntrospectedIndex[] = [];
  for (const row of indexRows) {
    if (!declaredSet.has(row.tablename)) continue;
    const columns = parseJsonStringArray(row.key_columns).map((c) =>
      c.trim().replace(/^"|"$/g, '')
    );
    const fullUniqueKey =
      pgBool(row.indisunique) &&
      row.access_method === 'btree' &&
      !pgBool(row.has_predicate) &&
      !pgBool(row.has_expr) &&
      Number(row.indnkeyatts) === Number(row.indnatts);
    indexes.push({
      name: present(row.indexname, 'row.indexname'),
      table: row.tablename,
      columns,
      fullUniqueKey,
      ...(!pgBool(row.indisvalid) ? { invalid: true } : {}),
    });
  }
  return indexes;
}

export function readDeclaredPostgresIndexes(
  client: CatalogReader,
  declared: ReadonlyDeclaredSchema
): Promise<readonly IntrospectedIndex[]> {
  return readPostgresIndexes(
    client,
    client.dbScope.schema,
    new Set(Object.keys(declared.tables))
  );
}

export async function isAbandonedPostgresIndex(
  client: CatalogReader,
  name: string
): Promise<boolean> {
  const rows = await client.query<{ indexname: string }>(sql`
    SELECT ic.relname AS indexname
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_namespace n ON n.oid = ic.relnamespace
    WHERE n.nspname = ${client.dbScope.schema}
      AND ic.relname = ${name}
      AND NOT i.indisvalid
      AND NOT EXISTS (
        SELECT 1
        FROM pg_stat_progress_create_index p
        WHERE p.index_relid = i.indexrelid
          AND p.datname = current_database()
      )
  `);
  return rows.length > 0;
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

const RECONCILE_ADVISORY_LOCK_KEY = '872014001234567890';

export function reconcileIsolationSql(): Sql<unknown> {
  return raw('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
}

export function reconcileLockSql(): Sql<Record<string, unknown>> {
  return sql`SELECT pg_advisory_xact_lock(${RECONCILE_ADVISORY_LOCK_KEY}::bigint) AS locked`;
}
