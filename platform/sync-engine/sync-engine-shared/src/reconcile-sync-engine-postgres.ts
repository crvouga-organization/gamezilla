import type { ReconcilePostgresSchemaOptions } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';

import { syncEngineServerSchema } from './tables';

export type ReconcileSyncEnginePostgresOptions = {
  readonly dbScope?: PostgresDbScope;
  readonly skipAdvisoryLock?: boolean;
  readonly alreadyInTransaction?: boolean;
  readonly indexPhase?: ReconcilePostgresSchemaOptions['indexPhase'];
  readonly preloadedCatalog?: ReconcilePostgresSchemaOptions['preloadedCatalog'];
};

export async function reconcileSyncEnginePostgres(
  client: SqlClient,
  options?: ReconcileSyncEnginePostgresOptions
): Promise<void> {
  const dbScope = options?.dbScope ?? createPostgresDbScope('public');
  await reconcilePostgresSchema(client, syncEngineServerSchema, dbScope, {
    skipAdvisoryLock: options?.skipAdvisoryLock ?? true,
    alreadyInTransaction: options?.alreadyInTransaction ?? true,
    ...(options?.indexPhase !== undefined
      ? { indexPhase: options.indexPhase }
      : {}),
    ...(options?.preloadedCatalog !== undefined
      ? { preloadedCatalog: options.preloadedCatalog }
      : {}),
  });
}
