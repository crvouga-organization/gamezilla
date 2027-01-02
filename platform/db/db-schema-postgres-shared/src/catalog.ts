// @sql-vendor-ok

import { present } from '@platform/assert-shared/present';
import { REPAIRABLE_DEFAULT_COLUMNS } from '@platform/db-schema-shared/catalog-hazards';
import { pgTypeToToken } from '@platform/db-schema-shared/type-map';
import type {
  CatalogHazard,
  CatalogHazardKind,
  IntrospectedCatalog,
  IntrospectedIndex,
  IntrospectedTable,
  ReadonlyDeclaredSchema,
} from '@platform/db-schema-shared/types';
import type { PostgresSqlClient } from '@platform/sql-client-shared/interface';
import { quotePgIdent } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql, SqlFragment } from '@platform/sql-shared/sql';
import sql, { join, raw } from '@platform/sql-shared/sql';

import { expansionMetadata } from './schema-release';

export type CatalogReader = Pick<PostgresSqlClient, 'query' | 'dbScope'>;

type ColumnRow = {
  expansion_tag?: string | null;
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
    ...expansionMetadata(row),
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

type RelationRow = {
  kind: string;
  table_name: string;
  name: string | null;
};

const DEFAULT_COLLATION_OID = 100;

const HAZARD_KINDS: ReadonlySet<string> = new Set([
  'trigger',
  'check',
  'foreign_key',
  'exclusion',
  'generated',
  'identity',
  'collation',
  'row_security',
  'rule',
] satisfies CatalogHazardKind[]);

function isHazardKind(kind: string): kind is CatalogHazardKind {
  return HAZARD_KINDS.has(kind);
}

function tableNamesSql(schemaName: string): Sql<RelationRow> {
  return sql<RelationRow>`
    SELECT 'table' AS kind, c.relname AS table_name, NULL::text AS name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND c.relkind IN ('r', 'p')
      AND NOT c.relispartition`;
}

type Scope = { readonly schemaName: string; readonly declared: SqlFragment };

function triggersSql({ schemaName, declared }: Scope): Sql<RelationRow> {
  return sql<RelationRow>`
    SELECT 'trigger' AS kind, c.relname AS table_name, tg.tgname::text AS name
    FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND c.relname IN (${declared})
      AND NOT tg.tgisinternal`;
}

function constraintsSql({ schemaName, declared }: Scope): Sql<RelationRow> {
  return sql<RelationRow>`
    SELECT
      CASE con.contype WHEN 'c' THEN 'check' WHEN 'f' THEN 'foreign_key' ELSE 'exclusion' END AS kind,
      c.relname AS table_name,
      con.conname::text AS name
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid OR c.oid = con.confrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND c.relname IN (${declared})
      AND con.contype IN ('c', 'f', 'x')`;
}

function columnShapesSql({ schemaName, declared }: Scope): Sql<RelationRow> {
  return sql<RelationRow>`
    SELECT
      CASE
        WHEN a.attgenerated <> '' THEN 'generated'
        WHEN a.attidentity <> '' THEN 'identity'
        ELSE 'collation'
      END AS kind,
      c.relname AS table_name,
      a.attname::text AS name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = ${schemaName}
      AND c.relkind IN ('r', 'p')
      AND c.relname IN (${declared})
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND (a.attgenerated <> '' OR a.attidentity <> '' OR a.attcollation NOT IN (0, ${DEFAULT_COLLATION_OID}))`;
}

function rowSecuritySql({ schemaName, declared }: Scope): Sql<RelationRow> {
  return sql<RelationRow>`
    SELECT 'row_security' AS kind, c.relname AS table_name, NULL::text AS name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND c.relkind IN ('r', 'p')
      AND c.relname IN (${declared})
      AND c.relrowsecurity`;
}

function rulesSql({ schemaName, declared }: Scope): Sql<RelationRow> {
  return sql<RelationRow>`
    SELECT 'rule' AS kind, c.relname AS table_name, r.rulename::text AS name
    FROM pg_rewrite r
    JOIN pg_class c ON c.oid = r.ev_class
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND c.relkind IN ('r', 'p')
      AND c.relname IN (${declared})`;
}

function relationsSql(
  schemaName: string,
  declaredSet: ReadonlySet<string>
): Sql<RelationRow> {
  if (declaredSet.size === 0) return tableNamesSql(schemaName);
  const scope: Scope = { schemaName, declared: join([...declaredSet]) };
  const branches = [
    tableNamesSql(schemaName),
    triggersSql(scope),
    constraintsSql(scope),
    columnShapesSql(scope),
    rowSecuritySql(scope),
    rulesSql(scope),
  ];
  return sql<RelationRow>`${join(branches, ' UNION ALL ', '', '')}`;
}

async function unmanagedRelations(
  client: CatalogReader,
  rows: readonly RelationRow[]
) {
  const redaction = (row: RelationRow) =>
    row.kind === 'trigger' && row.name === 'delivery_redact';
  if (client.dbScope.schema !== 'public' || !rows.some(redaction)) return rows;
  const trusted = await client.query(sql<{ table_name: string }>`
    SELECT c.relname AS table_name FROM pg_trigger tg
    JOIN pg_class c ON c.oid=tg.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE NOT tg.tgisinternal
      AND (tg.tgname = 'delivery_redact' AND tg.tgtype = 19 AND tg.tgenabled = 'O'
        AND n.nspname='public' AND tg.tgqual IS NULL AND tg.tgnargs=0 AND tg.tgattr::text=''
        AND EXISTS (
          SELECT 1 FROM pg_proc proc JOIN pg_namespace ns ON ns.oid=proc.pronamespace
          WHERE proc.oid=tg.tgfoid AND ns.nspname='delivery_api'
            AND proc.proname='redact_history' AND proc.prosecdef AND proc.proowner=ns.nspowner
        ))`);
  const managed = new Set(trusted.map((row) => row.table_name));
  return rows.filter((row) => !redaction(row) || !managed.has(row.table_name));
}

function collectRelations(rows: readonly RelationRow[]): {
  readonly allTableNames: Set<string>;
  readonly hazards: Map<string, CatalogHazard[]>;
} {
  const allTableNames = new Set<string>();
  const hazards = new Map<string, CatalogHazard[]>();
  for (const row of rows) {
    if (row.kind === 'table') {
      allTableNames.add(row.table_name);
      continue;
    }
    if (!isHazardKind(row.kind)) {
      throw new Error(
        `db-schema postgres catalog returned an unknown relation kind '${row.kind}'`
      );
    }
    const found = hazards.get(row.table_name) ?? [];
    found.push(
      row.name === null
        ? { kind: row.kind }
        : { kind: row.kind, name: row.name }
    );
    hazards.set(row.table_name, found);
  }
  return { allTableNames, hazards };
}

function defaultHazards(
  columns: readonly IntrospectedColumnOf[]
): CatalogHazard[] {
  return columns
    .filter(
      (col) =>
        col.columnDefault != null &&
        col.columnDefault !== '' &&
        !REPAIRABLE_DEFAULT_COLUMNS.has(col.name)
    )
    .map((col) => ({ kind: 'default', name: col.name }));
}

async function readDeclaredPostgresTables(
  client: CatalogReader,
  schemaName: string,
  declaredSet: ReadonlySet<string>,
  relationHazards: ReadonlyMap<string, readonly CatalogHazard[]>
): Promise<Map<string, IntrospectedTable>> {
  const tables = new Map<string, IntrospectedTable>();
  if (declaredSet.size === 0) return tables;

  const colRows = await client.query<ColumnRow>(sql`
    SELECT
      c.relname AS table_name,
      a.attname AS column_name,
      pg_catalog.col_description(c.oid, a.attnum) AS expansion_tag,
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
    const hazards = [
      ...(relationHazards.get(name) ?? []),
      ...defaultHazards(columns),
    ];
    tables.set(
      name,
      hazards.length === 0 ? { name, columns } : { name, columns, hazards }
    );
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
      unique: pgBool(row.indisunique),
      partial: pgBool(row.has_predicate),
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

  const relations = await client.query<RelationRow>(
    relationsSql(schemaName, declaredSet)
  );
  const { allTableNames, hazards } = collectRelations(
    await unmanagedRelations(client, relations)
  );

  const tables = await readDeclaredPostgresTables(
    client,
    schemaName,
    declaredSet,
    hazards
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
