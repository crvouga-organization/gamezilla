// @api-wall-ok

import { openPgClient } from '@pkgs/sql-client-postgres-server-ts/connect';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';

export const WORKER_PG_CLIENT_OPTIONS = {
  connectionTimeoutMillis: 2_000,
  query_timeout: 10_000,
  pipeline: true,
} as const;

export async function openReadinessDb(
  connectionString: string,
  dbScope: PostgresDbScope
): Promise<SqlClient> {
  const { sqlClient } = await openPgClient({
    connectionString,
    dbScope,
    skipDefaultPublicPin: true,
    clientOptions: WORKER_PG_CLIENT_OPTIONS,
  });
  return sqlClient;
}
