// @api-wall-ok

import { crash } from '@pkgs/assert-root-shared-ts/crash';
import { openReadinessPgClient } from '@pkgs/sql-client-postgres-server-ts/ping';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';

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
