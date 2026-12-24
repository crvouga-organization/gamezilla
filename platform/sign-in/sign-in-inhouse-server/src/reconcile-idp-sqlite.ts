import { idpSchema } from '@platform/sign-in-inhouse-shared/tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export async function reconcileIdpSqlite(client: SqlClient): Promise<void> {
  await reconcileSqliteSchema(client, idpSchema);
}
