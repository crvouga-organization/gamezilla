import { openReadinessDb } from '@libs/app-root-server-ts/open-readiness-db-postgres';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { postgresConnectionString } from '@libs/app-root-shared-ts/env';
import type { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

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
