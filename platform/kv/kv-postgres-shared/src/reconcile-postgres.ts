import type { ReconcilePostgresSchemaOptions } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { kvSchema } from '@platform/kv-shared/tables';
import type { Logger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';

import { applyKvStorageOptimizations } from './postgres-storage-knobs';

export type ReconcileKvPostgresOptions = {
  readonly dbScope?: PostgresDbScope;
  readonly skipAdvisoryLock?: boolean;
  readonly alreadyInTransaction?: boolean;
  readonly skipStorageOptimizations?: boolean;
  readonly indexPhase?: ReconcilePostgresSchemaOptions['indexPhase'];
  readonly preloadedCatalog?: ReconcilePostgresSchemaOptions['preloadedCatalog'];
};

export async function reconcileKvPostgres(
  client: SqlClient,
  logger: Logger,
  options?: ReconcileKvPostgresOptions
): Promise<void> {
  const dbScope = options?.dbScope ?? createPostgresDbScope('public');
  const log = logger.child({ reconcile: 'kv-postgres' });
  log.info('kv postgres reconcile: start');
  await reconcilePostgresSchema(client, kvSchema, dbScope, {
    skipAdvisoryLock: options?.skipAdvisoryLock ?? true,
    alreadyInTransaction: options?.alreadyInTransaction ?? true,
    ...(options?.indexPhase !== undefined
      ? { indexPhase: options.indexPhase }
      : {}),
    ...(options?.preloadedCatalog !== undefined
      ? { preloadedCatalog: options.preloadedCatalog }
      : {}),
  });
  if (!options?.skipStorageOptimizations) {
    await applyKvStorageOptimizations(client, log, {
      alreadyInTransaction: options?.alreadyInTransaction ?? false,
    });
  }
  log.info('kv postgres reconcile: complete');
}
