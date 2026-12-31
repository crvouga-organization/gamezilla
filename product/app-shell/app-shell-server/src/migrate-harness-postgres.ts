import { createLogger } from '@platform/logger-shared/logger';
import type { Pool } from '@platform/sql-client-postgres-shared/pg-types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { reconcilePostgres } from './reconcile-postgres';

export async function migrateHarnessPostgres(args: {
  readonly sqlClient: SqlClient;
  readonly pool: Pool;
  readonly now: () => number;
}): Promise<void> {
  const logger = createLogger({
    name: 'harness:migrate-postgres',
    level: 'silent',
    now: args.now,
  });
  const dbScope = appPostgresDbScope();
  await reconcilePostgres({
    sqlClient: args.sqlClient,
    logger,
    dbScope,
    clock: { now: args.now },
    skipAdvisoryLock: true,
    skipSqliteCompat: true,
  });
  void args.pool;
}
