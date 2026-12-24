import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';

import { entityStoreSchema } from './tables';

export async function reconcileEntityStoreSqlite(
  client: SqlClient
): Promise<void> {
  await reconcileSqliteSchema(client, entityStoreSchema);
}
