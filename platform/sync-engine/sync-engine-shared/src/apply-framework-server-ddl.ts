import type { SqlClient } from '@platform/sql-client-shared/interface';

import { reconcileSyncEnginePostgres } from './reconcile-sync-engine-postgres';

export async function applyFrameworkServerDdl(args: {
  sqlClient: SqlClient;
}): Promise<void> {
  await reconcileSyncEnginePostgres(args.sqlClient);
}
