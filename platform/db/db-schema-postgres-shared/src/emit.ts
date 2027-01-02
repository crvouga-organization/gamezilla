import { assert } from '@platform/assert-shared/singleton';
import {
  type BackfillExpression,
  printBackfillExpression,
} from '@platform/db-schema-shared/backfill-expression';
import type {
  CreateTableColumn,
  ServerOperation,
} from '@platform/db-schema-shared/operations';
import { assertPhysicalPostgres } from '@platform/db-schema-shared/physical-types';
import { PG_TYPE_SQL } from '@platform/db-schema-shared/type-map';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { ident, join, raw } from '@platform/sql-shared/sql';

export function pgStatStatementsExtensionSql(): Sql<void> {
  return sql`CREATE EXTENSION IF NOT EXISTS pg_stat_statements SCHEMA public`;
}

function pgTypeOf(col: {
  type: keyof typeof PG_TYPE_SQL;
  physicalPostgres?: string;
}): Sql<void> {
  if (col.physicalPostgres !== undefined) {
    assertPhysicalPostgres(col.physicalPostgres, 'physicalPostgres');
    return raw(col.physicalPostgres.toLowerCase());
  }
  return raw(PG_TYPE_SQL[col.type]);
}

function columnDdl(col: CreateTableColumn): Sql<void> {
  const typeSql = pgTypeOf(col);
  if (col.isPrimaryKey) {
    return sql`${ident(col.name)} ${typeSql} primary key`;
  }
  return sql`${ident(col.name)} ${typeSql}`;
}

type IndexServerOperation = Extract<
  ServerOperation,
  { kind: 'create_index' | 'drop_invalid_index' }
>;

function emitIndexOperation(
  op: IndexServerOperation,
  concurrently: boolean
): Sql<unknown> {
  if (op.kind === 'drop_invalid_index') {
    if (concurrently) {
      return sql`DROP INDEX CONCURRENTLY IF EXISTS ${ident(op.name)}`;
    }
    return sql`DROP INDEX IF EXISTS ${ident(op.name)}`;
  }
  const cols = op.columns.map((c) => ident(c));
  const whereClause =
    op.whereNull !== undefined && op.whereNull.length > 0
      ? sql` WHERE ${join(
          op.whereNull.map((c) => sql`${ident(c)} IS NULL`),
          ' AND '
        )}`
      : raw('');
  if (concurrently) {
    return sql`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${ident(op.name)} ON ${ident(op.table)} (${join(cols, ', ')})${whereClause}`;
  }
  return sql`CREATE INDEX IF NOT EXISTS ${ident(op.name)} ON ${ident(op.table)} (${join(cols, ', ')})${whereClause}`;
}

function emitCreateTable(
  op: Extract<ServerOperation, { kind: 'create_table' }>
): Sql<unknown> {
  const cols = op.columns.map((c) => columnDdl(c));
  return sql`CREATE TABLE ${ident(op.table)} (${join(cols, ', ')})`;
}

function emitBackfill(
  op: Extract<ServerOperation, { kind: 'backfill' }>
): Sql<unknown> {
  const expression = raw(printBackfillExpression(op.expression, 'postgres'));
  return sql`UPDATE ${ident(op.table)} SET ${ident(op.column)} = ${expression} WHERE ${ident(op.column)} IS NULL`;
}

function concurrentlyOption(options?: {
  readonly concurrently?: boolean;
}): boolean {
  return options?.concurrently ?? true;
}

export function emitServerOperation(
  op: ServerOperation,
  options?: { readonly concurrently?: boolean }
): Sql<unknown> {
  const concurrently = concurrentlyOption(options);
  switch (op.kind) {
    case 'create_table':
      return emitCreateTable(op);
    case 'add_column': {
      const typeSql = pgTypeOf(op);
      return sql`ALTER TABLE ${ident(op.table)} ADD COLUMN ${ident(op.column)} ${typeSql}`;
    }
    case 'backfill':
      return emitBackfill(op);
    case 'create_unique_index': {
      const cols = op.columns.map((c) => ident(c));
      return sql`CREATE UNIQUE INDEX ${ident(op.name)} ON ${ident(op.table)} (${join(cols, ', ')})`;
    }
    case 'create_index':
    case 'drop_invalid_index':
      return emitIndexOperation(op, concurrently);
    case 'drop_not_null':
      return sql`ALTER TABLE ${ident(op.table)} ALTER COLUMN ${ident(op.column)} DROP NOT NULL`;
    case 'widen_integer':
      return sql`ALTER TABLE ${ident(op.table)} ALTER COLUMN ${ident(op.column)} TYPE bigint`;
    case 'drop_default':
      return sql`ALTER TABLE ${ident(op.table)} ALTER COLUMN ${ident(op.column)} DROP DEFAULT`;
  }
}

export function emitAddColumnWithConstant(
  op: Extract<ServerOperation, { kind: 'add_column' }>,
  value: BackfillExpression
): readonly Sql<unknown>[] {
  const literal = raw(printBackfillExpression(value, 'postgres'));
  return [
    sql`ALTER TABLE ${ident(op.table)} ADD COLUMN ${ident(op.column)} ${pgTypeOf(op)} DEFAULT ${literal}`,
    sql`ALTER TABLE ${ident(op.table)} ALTER COLUMN ${ident(op.column)} DROP DEFAULT`,
  ];
}

export const FORBIDDEN_SERVER_DDL =
  /\bDROP TABLE\b|\bDROP COLUMN\b|ALTER (TABLE .+ )?ALTER COLUMN .+ TYPE (?!bigint\b)|\bRENAME\b|\bDROP VIEW\b|\bDROP TYPE\b|\bTRUNCATE\b/i;

export const columnExpansion = sql`
CREATE OR REPLACE FUNCTION delivery_api.add_column(target text, spec jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $body$
DECLARE
  col text := spec->>'name';
  typ text := spec->>'type';
  version bigint := (spec->>'release')::bigint;
  source_col text := spec->>'source';
  initial text := spec->>'initial';
  marker text;
BEGIN
  IF target IS NULL OR target !~ '^[a-z][a-z0-9_]{0,62}$'
     OR col IS NULL OR col !~ '^[a-z][a-z0-9_]{0,62}$'
     OR typ IS NULL OR typ NOT IN ('uuid','text','bigint','int4','boolean','timestamptz','jsonb','double precision','bytea','numeric','date','varchar')
     OR version < 1 OR version > 9007199254740991
  THEN RAISE EXCEPTION 'Invalid column expansion'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=target AND c.relkind='r'
      AND NOT c.relispartition AND NOT c.relhassubclass
      AND has_table_privilege((SELECT delivery FROM delivery_api.principals), c.oid, 'SELECT')
      AND pg_has_role(current_user,c.relowner,'USAGE')
  ) THEN RAISE EXCEPTION 'Unmanaged expansion target'; END IF;
  IF source_col IS NOT NULL AND (
    version IS NULL OR initial IS NOT NULL OR source_col !~ '^[a-z][a-z0-9_]{0,62}$'
    OR NOT EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid=format('public.%I',target)::regclass
        AND attname=source_col AND attnum>0 AND NOT attisdropped
        AND atttypid=typ::regtype AND NOT attnotnull
    )
  ) THEN RAISE EXCEPTION 'Invalid copy source'; END IF;
  EXECUTE format('ALTER TABLE ONLY public.%I ADD COLUMN %I %s%s',target,col,typ,
    CASE WHEN initial IS NULL THEN '' ELSE format(' DEFAULT %L',initial) END);
  IF initial IS NOT NULL THEN
    EXECUTE format('ALTER TABLE ONLY public.%I ALTER COLUMN %I DROP DEFAULT',target,col);
  END IF;
  IF version IS NOT NULL THEN
    marker := format('db-schema:expand:%s:%s:%s:%s:%s',target,col,typ,version,source_col);
    EXECUTE format('COMMENT ON COLUMN public.%I.%I IS %L',target,col,marker);
  END IF;
END $body$`;

export const tableExpansion = sql`
CREATE OR REPLACE FUNCTION delivery_api.create_table(target text, cols jsonb, keys jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $body$
DECLARE
  item jsonb;
  members text;
BEGIN
  IF target IS NULL OR target !~ '^[a-z][a-z0-9_]{0,62}$'
     OR jsonb_typeof(cols) IS DISTINCT FROM 'array' OR jsonb_typeof(keys) IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'Invalid table expansion'; END IF;
  EXECUTE format('CREATE TABLE public.%I (id text PRIMARY KEY, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz)',target);
  EXECUTE format('GRANT SELECT ON public.%I TO %I',target,(SELECT delivery FROM delivery_api.principals));
  FOR item IN SELECT jsonb_array_elements(cols) LOOP
    PERFORM delivery_api.add_column(target,item);
  END LOOP;
  PERFORM delivery_api.grant_table(target);
  FOR item IN SELECT jsonb_array_elements(keys) LOOP
    IF (item->>'name') !~ '^ux_[a-z][a-z0-9_]{0,39}_[0-9a-f]{16}$'
    THEN RAISE EXCEPTION 'Invalid unique key'; END IF;
    SELECT string_agg(format('%I',value),', ' ORDER BY ordinality) INTO members
      FROM jsonb_array_elements_text(item->'columns') WITH ORDINALITY;
    EXECUTE format('CREATE UNIQUE INDEX %I ON public.%I (%s)',item->>'name',target,members);
  END LOOP;
END $body$`;

export function provisionPrincipals(roles: {
  runtime: string;
  delivery: string;
}) {
  return [
    sql`CREATE TABLE IF NOT EXISTS delivery_api.principals (runtime name NOT NULL, delivery name NOT NULL, CHECK(runtime<>delivery))`,
    sql`REVOKE ALL ON delivery_api.principals FROM PUBLIC`,
    sql`DELETE FROM delivery_api.principals`,
    sql`INSERT INTO delivery_api.principals(runtime,delivery) VALUES (${roles.runtime},${roles.delivery})`,
  ] as const;
}

const PG_PARTITION_IDENT_RE = /^[a-z][a-z0-9_]{0,62}$/;
const MAX_PARTITION_PARENT_IDENT_LENGTH = 54;
const MONTHLY_PARTITION_SUFFIX_RE = /^(\d{4})_(0[1-9]|1[0-2])$/;
const MONTHLY_TIMESTAMP_BOUND_RE = /^\d{4}-(0[1-9]|1[0-2])-01T00:00:00\.000Z$/;
const MONTHLY_PREFIX_BOUND_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export type PartitionedTableColumn = {
  readonly name: string;
  readonly type: keyof typeof PG_TYPE_SQL;
  readonly physicalPostgres?: string;
};

export type PartitionedTableSpec = {
  readonly table: string;
  readonly partitionColumn: string;
  readonly columns: readonly PartitionedTableColumn[];
};

export type PartitionedIndexSpec = {
  readonly name: string;
  readonly table: string;
  readonly columns: readonly string[];
  readonly whereNull?: readonly string[];
};

function assertPartitionIdent(value: string, label: string): void {
  assert.ok(
    PG_PARTITION_IDENT_RE.test(value),
    `${label} must be a valid snake_case postgres identifier: ${value}`
  );
}

function assertMonthlyChildPartitionName(
  table: string,
  partitionName: string
): void {
  assertPartitionIdent(table, 'partition parent table');
  assert.ok(
    table.length <= MAX_PARTITION_PARENT_IDENT_LENGTH,
    `partition parent table name exceeds ${String(MAX_PARTITION_PARENT_IDENT_LENGTH)} characters: ${table}`
  );
  assertPartitionIdent(partitionName, 'monthly partition name');
  const expectedPrefix = `${table}_p`;
  assert.ok(
    partitionName.startsWith(expectedPrefix),
    `monthly partition '${partitionName}' must belong to parent '${table}'`
  );
  const suffix = partitionName.slice(expectedPrefix.length);
  assert.ok(
    MONTHLY_PARTITION_SUFFIX_RE.test(suffix),
    `monthly partition '${partitionName}' must end with _pYYYY_MM`
  );
}

function assertMonthlyBoundLiteral(bound: string, label: string): void {
  assert.ok(
    MONTHLY_TIMESTAMP_BOUND_RE.test(bound) ||
      MONTHLY_PREFIX_BOUND_RE.test(bound),
    `${label} must be a UTC month start ISO timestamp or YYYY-MM prefix: ${bound}`
  );
}

export function emitCreatePartitionedTable(
  spec: PartitionedTableSpec
): Sql<unknown> {
  assertPartitionIdent(spec.table, 'partitioned table');
  assert.ok(
    spec.table.length <= MAX_PARTITION_PARENT_IDENT_LENGTH,
    `partitioned table name exceeds ${String(MAX_PARTITION_PARENT_IDENT_LENGTH)} characters: ${spec.table}`
  );
  assertPartitionIdent(spec.partitionColumn, 'partition column');
  assert.ok(
    spec.columns.length > 0,
    'partitioned table must declare at least one column'
  );
  const seen = new Set<string>();
  for (const col of spec.columns) {
    assertPartitionIdent(col.name, 'partitioned table column');
    assert.ok(
      !seen.has(col.name),
      `duplicate column '${col.name}' in partitioned table '${spec.table}'`
    );
    seen.add(col.name);
  }
  assert.ok(seen.has('id'), `partitioned table '${spec.table}' requires id`);
  assert.ok(
    seen.has(spec.partitionColumn),
    `partitioned table '${spec.table}' requires partition column '${spec.partitionColumn}'`
  );
  const pkColumns =
    spec.partitionColumn === 'id' ? ['id'] : ['id', spec.partitionColumn];
  const pkSet = new Set(pkColumns);
  const columnDefs = spec.columns.map((col) => {
    const typeSql = pgTypeOf(col);
    return pkSet.has(col.name)
      ? sql`${ident(col.name)} ${typeSql} NOT NULL`
      : sql`${ident(col.name)} ${typeSql}`;
  });
  const pkIdents = pkColumns.map((col) => ident(col));
  return sql`CREATE TABLE ${ident(spec.table)} (${join(columnDefs, ', ')}, PRIMARY KEY (${join(pkIdents, ', ')})) PARTITION BY RANGE (${ident(spec.partitionColumn)})`;
}

export function emitCreatePartitionedIndex(
  spec: PartitionedIndexSpec
): Sql<unknown> {
  assertPartitionIdent(spec.name, 'partitioned index name');
  assertPartitionIdent(spec.table, 'partitioned index table');
  assert.ok(spec.columns.length > 0, 'partitioned index requires columns');
  for (const col of spec.columns) {
    assertPartitionIdent(col, 'partitioned index column');
  }
  const cols = spec.columns.map((col) => ident(col));
  const whereClause =
    spec.whereNull !== undefined && spec.whereNull.length > 0
      ? (() => {
          for (const col of spec.whereNull) {
            assertPartitionIdent(col, 'partitioned index whereNull column');
          }
          return sql` WHERE ${join(
            spec.whereNull.map((col) => sql`${ident(col)} IS NULL`),
            ' AND '
          )}`;
        })()
      : raw('');
  return sql`CREATE INDEX IF NOT EXISTS ${ident(spec.name)} ON ${ident(spec.table)} (${join(cols, ', ')})${whereClause}`;
}

export function emitCreateMonthlyPartition(spec: {
  readonly table: string;
  readonly partitionName: string;
  readonly lowerBound: string;
  readonly upperBound: string;
}): Sql<unknown> {
  assertMonthlyChildPartitionName(spec.table, spec.partitionName);
  assertMonthlyBoundLiteral(spec.lowerBound, 'lowerBound');
  assertMonthlyBoundLiteral(spec.upperBound, 'upperBound');
  assert.ok(
    spec.lowerBound < spec.upperBound,
    'monthly partition lowerBound must precede upperBound'
  );
  const lowerLiteral = raw(`'${spec.lowerBound}'`);
  const upperLiteral = raw(`'${spec.upperBound}'`);
  return sql`CREATE TABLE IF NOT EXISTS ${ident(spec.partitionName)} PARTITION OF ${ident(spec.table)} FOR VALUES FROM (${lowerLiteral}) TO (${upperLiteral})`;
}

export function emitDetachMonthlyPartition(spec: {
  readonly table: string;
  readonly partitionName: string;
  readonly concurrently?: boolean;
}): Sql<unknown> {
  assertMonthlyChildPartitionName(spec.table, spec.partitionName);
  if (spec.concurrently === true) {
    return sql`ALTER TABLE ${ident(spec.table)} DETACH PARTITION ${ident(spec.partitionName)} CONCURRENTLY`;
  }
  return sql`ALTER TABLE ${ident(spec.table)} DETACH PARTITION ${ident(spec.partitionName)}`;
}

export function emitDropDetachedMonthlyPartition(spec: {
  readonly table: string;
  readonly partitionName: string;
}): Sql<unknown> {
  assertMonthlyChildPartitionName(spec.table, spec.partitionName);
  return sql`DROP TABLE IF EXISTS ${ident(spec.partitionName)}`;
}

export function emitPartitionLockTimeout(timeoutMs: number): Sql<unknown> {
  assert.inRange(
    timeoutMs,
    100,
    30_000,
    'partition lock timeout must be between 100ms and 30000ms'
  );
  assert.ok(
    Number.isInteger(timeoutMs),
    'partition lock timeout must be a whole integer number of milliseconds'
  );
  return raw(`SET LOCAL lock_timeout = '${String(timeoutMs)}ms'`);
}
