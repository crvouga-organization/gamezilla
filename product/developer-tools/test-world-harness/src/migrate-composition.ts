import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { reconcileEntityStoreSqlite } from '@platform/entity-store-shared/reconcile-sqlite';
import { reconcileKvSqlite } from '@platform/kv-shared/reconcile-sqlite';
import { ensurePostgresSchema } from '@platform/sql-client-postgres-shared/ensure-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

import type { HarnessComposition, MigrateHarnessPostgres } from './composition';
import { harnessPostgresSchemas } from './postgres-schemas';

const HARNESS_RECONCILE = {
  skipAdvisoryLock: true,
  alreadyInTransaction: false,
} as const;

async function reconcileHarnessSchemas(
  sqlClient: SqlClient,
  app: ComposedSubs,
  now: () => number
): Promise<void> {
  const dbScope: PostgresDbScope = appPostgresDbScope();
  await ensurePostgresSchema(sqlClient, dbScope);
  for (const entry of harnessPostgresSchemas(app)) {
    if (entry.reconcile !== undefined) {
      await entry.reconcile({ sqlClient, dbScope, now });
    } else {
      await reconcilePostgresSchema(sqlClient, entry.schema, dbScope, {
        ...HARNESS_RECONCILE,
        indexPhase: 'inline',
      });
    }
  }
}

function migrateCompositionPostgres(app: ComposedSubs): MigrateHarnessPostgres {
  return async (args) => {
    await reconcileHarnessSchemas(args.sqlClient, app, args.now);
  };
}

export function compositionMigratePostgres(
  composition: HarnessComposition
): MigrateHarnessPostgres {
  return (
    composition.migratePostgres ?? migrateCompositionPostgres(composition.app)
  );
}

export async function migrateCompositionClientSqlite(
  app: ComposedSubs,
  args: { readonly sqlClient: SqlClient; readonly now: () => number }
): Promise<void> {
  await migrateLocalSchema(args.sqlClient, {
    domainSchema: app.schema,
    cacheTableNames: app.tableNames,
  });
  await reconcileKvSqlite(args.sqlClient);
  await reconcileEntityStoreSqlite(args.sqlClient);
  void args.now;
}
