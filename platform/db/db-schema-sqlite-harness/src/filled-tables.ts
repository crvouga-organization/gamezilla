import type { ColumnType, Schema } from '@platform/db-schema-shared/types';
import { MANAGED_IMPLICIT_COLUMNS } from '@platform/db-schema-shared/types';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk, ident, idents, type Value } from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';

export type CellOf = (column: string, type: ColumnType) => Value;

export async function openFilledTables(
  schema: Schema,
  rows: readonly CellOf[]
): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await reconcileSqliteSchema(db, schema);
  await mapSqlPerTable(
    Object.entries(schema.snapshot().tables),
    async ([table, own]) => {
      const columns = Object.entries({ ...own, ...MANAGED_IMPLICIT_COLUMNS });
      const cells = rows.map((cellOf) =>
        columns.map(([column, type]) => cellOf(column, type))
      );
      await db.run(sql<void>`
        INSERT OR IGNORE INTO ${ident(table)}
          (${idents(columns.map(([column]) => column))})
        VALUES ${bulk(cells)}
      `);
    }
  );
  return db;
}
