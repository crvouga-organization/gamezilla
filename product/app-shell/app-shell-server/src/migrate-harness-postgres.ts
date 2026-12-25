import { createLogger } from '@platform/logger-shared/logger';
import type { Pool } from '@platform/sql-client-postgres-shared/pg-types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { reconcilePostgres } from './reconcile-postgres';

export const HARNESS_MIGRATE_SOURCE_DIR =
  'product/app-shell/app-shell-server/src';

export const HARNESS_EMULATES_POSTGRES_DATABASE_URL =
  'postgresql://emulates-postgres/harness';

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
