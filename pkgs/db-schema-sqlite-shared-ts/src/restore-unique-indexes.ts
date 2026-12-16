import {
  asSchemaIdent,
  fingerprintForIndexDef,
} from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import type { IndexDef, Schema } from '@pkgs/db-schema-root-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { ident, join } from '@pkgs/sql-root-shared-ts/sql';
import { readSqliteCatalog } from './catalog';
import { emitClientOperation } from './emit';

async function restoreUniqueIndex(
  client: SqlClient,
  def: IndexDef
): Promise<void> {
  const [table, ...columns] = def;
  const keys = join(
    columns.map((column) => ident(column)),
    ', '
  );
  const keyed = join(
    columns.map((column) => sql`${ident(column)} IS NOT NULL`),
    ' AND '
  );
  await client.transaction(async (tx) => {
    await tx.run(sql`DELETE FROM ${ident(table)} WHERE ${keyed} AND rowid NOT IN (
      SELECT MAX(rowid) FROM ${ident(table)} WHERE ${keyed} GROUP BY ${keys}
    )`);
    await tx.run(
      emitClientOperation({
        kind: 'create_unique_index',
        name: fingerprintForIndexDef(def, true),
        table: asSchemaIdent(table),
        columns: columns.map((column) => asSchemaIdent(column)),
      })
    );
  });
}

export async function restoreSqliteUniqueIndexes(
  client: SqlClient,
  schemas: readonly Schema[]
): Promise<void> {
  const catalog = await readSqliteCatalog(client);
  const indexed = new Set<string>(catalog.indexes.map((index) => index.name));
  const missing = schemas
    .flatMap((schema) => schema._declared.uniqueIndexes)
    .filter(
      (def) =>
        catalog.tables.has(def[0]) &&
        !indexed.has(fingerprintForIndexDef(def, true))
    );
  for (const def of missing) await restoreUniqueIndex(client, def);
}
