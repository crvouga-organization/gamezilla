import { printBackfillExpression } from '@platform/db-schema-shared/backfill-expression';
import type {
  ClientOperation,
  CreateTableColumn,
} from '@platform/db-schema-shared/operations';
import { assertPhysicalSqlite } from '@platform/db-schema-shared/physical-types';
import { SQLITE_TYPE_SQL } from '@platform/db-schema-shared/type-map';
import type { ColumnType } from '@platform/db-schema-shared/types';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { ident, join, raw } from '@platform/sql-shared/sql';

function sqliteTypeOf(col: {
  type: ColumnType;
  physicalSqlite?: string;
}): string {
  if (col.physicalSqlite === undefined) return SQLITE_TYPE_SQL[col.type];
  assertPhysicalSqlite(col.physicalSqlite, 'physicalSqlite');
  return col.physicalSqlite.toUpperCase();
}

function columnDdl(col: CreateTableColumn): Sql<void> {
  const typeSql = raw(sqliteTypeOf(col));
  if (col.isPrimaryKey) {
    return sql`${ident(col.name)} ${typeSql} PRIMARY KEY`;
  }
  return sql`${ident(col.name)} ${typeSql}`;
}

export function emitClientOperation(op: ClientOperation): Sql<unknown> {
  switch (op.kind) {
    case 'create_table': {
      const cols = op.columns.map((c) => columnDdl(c));
      return sql`CREATE TABLE ${ident(op.table)} (${join(cols, ', ')}) STRICT`;
    }
    case 'add_column': {
      const typeSql = raw(sqliteTypeOf(op));
      return sql`ALTER TABLE ${ident(op.table)} ADD COLUMN ${ident(op.column)} ${typeSql}`;
    }
    case 'backfill': {
      const expression = raw(printBackfillExpression(op.expression, 'sqlite'));
      return sql`UPDATE ${ident(op.table)} SET ${ident(op.column)} = ${expression} WHERE ${ident(op.column)} IS NULL`;
    }
    case 'create_unique_index': {
      const cols = op.columns.map((c) => ident(c));
      return sql`CREATE UNIQUE INDEX ${ident(op.name)} ON ${ident(op.table)} (${join(cols, ', ')})`;
    }
    case 'create_index': {
      const cols = op.columns.map((c) => ident(c));
      const whereClause =
        op.whereNull !== undefined && op.whereNull.length > 0
          ? sql` WHERE ${join(
              op.whereNull.map((c) => sql`${ident(c)} IS NULL`),
              ' AND '
            )}`
          : raw('');
      return sql`CREATE INDEX ${ident(op.name)} ON ${ident(op.table)} (${join(cols, ', ')})${whereClause}`;
    }
  }
}

const NAME = '[A-Za-z_][A-Za-z0-9_]*';
const COLUMN = `${NAME} (?:TEXT|INTEGER|REAL|BLOB)`;
const NAMES = `${NAME}(?:, ${NAME})*`;
const BACKFILL = `(?:'(?:[^'\\n]|'')*'|[A-Za-z0-9_"(), |])+`;
const PERMITTED_CLIENT_SQL: readonly RegExp[] = [
  new RegExp(
    `^CREATE TABLE ${NAME} \\(${COLUMN} PRIMARY KEY(?:, ${COLUMN})*\\) STRICT$`
  ),
  new RegExp(`^ALTER TABLE ${NAME} ADD COLUMN ${COLUMN}$`),
  new RegExp(`^UPDATE ${NAME} SET (${NAME}) = ${BACKFILL} WHERE \\1 IS NULL$`),
  new RegExp(`^CREATE UNIQUE INDEX ${NAME} ON ${NAME} \\(${NAMES}\\)$`),
  new RegExp(
    `^CREATE INDEX ${NAME} ON ${NAME} \\(${NAMES}\\)(?: WHERE ${NAME} IS NULL(?: AND ${NAME} IS NULL)*)?$`
  ),
];

export function assertClientSqlAllowed(statementSql: string): void {
  if (PERMITTED_CLIENT_SQL.some((shape) => shape.test(statementSql))) return;
  throw new Error(
    `db-schema sqlite refused SQL outside the reconcile statement shapes: ${statementSql}`
  );
}
