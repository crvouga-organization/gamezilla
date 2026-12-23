import { openReadinessDb } from '@product/app-server/open-readiness-db-postgres';
import type { ApiWorkerEnv } from '@product/app-shared/env';
import { postgresConnectionString } from '@product/app-shared/env';
import type { appPostgresDbScope } from '@product/db-shared/scope';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export function openReadinessSqlClient(args: {
  readonly env: ApiWorkerEnv;
  readonly databaseUrl: string;
  readonly dbScope: ReturnType<typeof appPostgresDbScope>;
}): Promise<SqlClient> {
  return openReadinessDb(
    postgresConnectionString(args.env, args.databaseUrl),
    args.dbScope
  );
}
