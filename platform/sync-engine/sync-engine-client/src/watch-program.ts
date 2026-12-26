import type { WatchProgram } from '@platform/sql-client-shared/interface';
import sql, { type Sql } from '@platform/sql-shared/sql';

declare const __SQLITE_TRANSACTION_PROGRAM__: string | undefined;
const moduleName =
  typeof __SQLITE_TRANSACTION_PROGRAM__ === 'string'
    ? __SQLITE_TRANSACTION_PROGRAM__
    : undefined;
const programs = new WeakMap<Sql<unknown>, WatchProgram>();

export function withWatchProgram<T>(
  query: Sql<T>,
  name: string,
  module = moduleName
) {
  if (!module) return query;
  const projected = sql<T>`${query}`;
  programs.set(projected, { name, module });
  return projected;
}

export function watchProgram(query: Sql<unknown>) {
  return programs.get(query);
}

export function watchKey(query: Sql<unknown>) {
  const program = watchProgram(query);
  const base = query.sql + '\0' + JSON.stringify(query.values);
  return program ? base + '\0' + JSON.stringify(program) : base;
}
