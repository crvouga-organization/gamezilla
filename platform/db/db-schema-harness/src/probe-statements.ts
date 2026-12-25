import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { ident, join } from '@pkgs/sql-root-shared-ts/sql';

export type StoredIndex = {
  readonly name: string;
  readonly valid: boolean;
  readonly definition: string;
};

export const POSTGRES_INDEXES = sql<StoredIndex>`SELECT c.relname AS name, i.indisvalid AS valid, pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid`;

type Cells = Readonly<Record<string, string | number | null | undefined>>;

export function insertRow(cells: Cells): Sql<void> {
  return sql`INSERT INTO ${ident('w')} (${join(
    Object.keys(cells).map((name) => ident(name)),
    ', '
  )}) VALUES (${join(
    Object.values(cells).map((value) => sql`${value}`),
    ', '
  )})`;
}

export function selectColumns(
  names: readonly string[]
): Sql<Record<string, unknown>> {
  return sql<Record<string, unknown>>`SELECT ${join(
    names.map((name) => ident(name)),
    ', '
  )} FROM ${ident('w')}`;
}
