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
