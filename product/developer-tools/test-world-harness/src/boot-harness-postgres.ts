import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { LOCAL_DATABASE_URL } from '@platform/postgres-local-shared/ports';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export type HarnessPostgresHandle = {
  readonly pool: ReturnType<typeof createPgPool>['pool'];
  readonly sqlClient: SqlClient;
  readonly databaseUrl: string;
  stop(): Promise<void>;
};

export function bootHarnessPostgres(
  databaseUrl: string = LOCAL_DATABASE_URL
): Promise<HarnessPostgresHandle> {
  const dbScope = appPostgresDbScope();
  const { pool, sqlClient } = createPgPool({
    connectionString: databaseUrl,
    dbScope,
    max: 4,
  });
  return Promise.resolve({
    pool,
    sqlClient,
    databaseUrl,
    async stop() {
      await pool.end();
    },
  });
}
