import { SQL_BATCH_LIMIT } from '@pkgs/sql-client-root-shared-ts/statements';
import { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { SqlWire } from './rpc';

export function isSqlWire(value: unknown): value is SqlWire {
  return (
    typeof value === 'object' &&
    value !== null &&
    'sql' in value &&
    typeof value.sql === 'string' &&
    'values' in value &&
    Array.isArray(value.values)
  );
}

export function sqlBatchFromWire(statements: unknown): Sql<unknown>[] {
  if (
    !Array.isArray(statements) ||
    statements.length === 0 ||
    statements.length > SQL_BATCH_LIMIT ||
    !statements.every(isSqlWire)
  )
    throw new Error('Invalid SQLite statement batch');
  return statements.map((statement) => sqlFromWire(statement));
}

export function sqlFromWire<
  T extends Record<string, unknown> = Record<string, unknown>,
>(wire: SqlWire): Sql<T> {
  const strings = wire.sql.split('?');
  return new Sql<T>(strings, wire.values);
}
