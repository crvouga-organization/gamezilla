// @sql-vendor-ok

import { missingUniqueIndexes } from '@pkgs/db-schema-root-shared-ts/compatibility';
import {
  asPhysicalIdent,
  fingerprintForIndexDef,
} from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import type {
  IndexDef,
  IntrospectedCatalog,
  ReadonlyDeclaredSchema,
} from '@pkgs/db-schema-root-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { runSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { raw } from '@pkgs/sql-root-shared-ts/sql';

function quoted(name: string): string {
  return `"${asPhysicalIdent(name)}"`;
}

function restoreStatements(
  def: IndexDef,
  catalog: IntrospectedCatalog
): readonly Sql<unknown>[] {
  const [table, ...columns] = def;
  const existing = catalog.tables.get(table)?.columns ?? [];
  const has = (name: string): boolean =>
    existing.some((col) => col.name === name);
  if (!columns.every(has)) return [];
  const keys = columns.map(quoted).join(', ');
  const present = columns.map((c) => `${quoted(c)} IS NOT NULL`).join(' AND ');
  const order = has('updated_at')
    ? '"updated_at" DESC, rowid DESC'
    : 'rowid DESC';
  const name = quoted(fingerprintForIndexDef(def, true));
  return [
    raw(
      `DELETE FROM ${quoted(table)} WHERE rowid IN (SELECT rowid FROM (SELECT rowid, ROW_NUMBER() OVER (PARTITION BY ${keys} ORDER BY ${order}) AS rank FROM ${quoted(table)} WHERE ${present}) WHERE rank > 1)`
    ),
    raw(`DROP INDEX IF EXISTS ${name}`),
    raw(`CREATE UNIQUE INDEX ${name} ON ${quoted(table)} (${keys})`),
  ];
}

export async function restoreSqliteUniqueIndexes(
  client: SqlClient,
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog,
  skipTables: ReadonlySet<string> = new Set()
): Promise<void> {
  const defs = missingUniqueIndexes(declared, catalog).filter(
    (def) => !skipTables.has(def[0])
  );
  const statements = defs.flatMap((def) => restoreStatements(def, catalog));
  if (statements.length === 0) return;
  await client.transaction((tx) => runSqlStatements(tx, statements));
}
