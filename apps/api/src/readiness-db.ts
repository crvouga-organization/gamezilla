import type { SqlClient } from '@platform/sql-client-shared/interface';
import { openReadinessDb } from '@product/app-root-server/open-readiness-db-postgres';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { postgresConnectionString } from '@product/app-root-shared/env';
import type { appPostgresDbScope } from '@product/infra-storage-shared/scope';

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
