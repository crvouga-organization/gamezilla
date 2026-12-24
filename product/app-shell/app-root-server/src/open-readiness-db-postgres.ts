// @api-wall-ok

import { crash } from '@platform/assert-shared/crash';
import { openReadinessPgClient } from '@platform/sql-client-postgres-server/ping';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';

export const WORKER_PG_CLIENT_OPTIONS = {
  connectionTimeoutMillis: 2_000,
  query_timeout: 10_000,
  pipeline: true,
} as const;

export function openReadinessDb(
  connectionString: string,
  dbScope: PostgresDbScope
): Promise<SqlClient> {
  crash(
    dbScope.schema === 'public',
    'openReadinessDb requires the public schema scope'
  );
  return openReadinessPgClient({
    connectionString,
    clientOptions: WORKER_PG_CLIENT_OPTIONS,
  });
}
