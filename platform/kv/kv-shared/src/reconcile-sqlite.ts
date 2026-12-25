import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';

import { kvSchema } from './tables';

export async function reconcileKvSqlite(client: SqlClient): Promise<void> {
  await reconcileSqliteSchema(client, kvSchema);
}
