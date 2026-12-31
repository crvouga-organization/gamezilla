// @sql-vendor-ok

import type { Clock } from '@platform/clock-shared/types';
import {
  readPostgresCatalogForTables,
  reconcileIsolationSql,
  reconcileLockSql,
  sliceCatalogForSchema,
} from '@platform/db-schema-postgres-shared/catalog';
import { expandDeclaredTables } from '@platform/db-schema-postgres-shared/delivery';
import { lockTimeoutSql } from '@platform/db-schema-postgres-shared/locked-table-phase';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { atSchemaRelease } from '@platform/db-schema-postgres-shared/schema-release';
import { planServer } from '@platform/db-schema-shared/plan-server';
import { reconcileEntityStorePostgres } from '@platform/entity-store-shared/reconcile-postgres';
import { entityStoreSchema } from '@platform/entity-store-shared/tables';
import { reconcileKvPostgres } from '@platform/kv-postgres-shared/reconcile-postgres';
import { kvSchema } from '@platform/kv-shared/tables';
import type { Logger } from '@platform/logger-shared/logger';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutboxPostgres } from '@platform/outbox-shared/reconcile';
import { outboxSchema } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { reconcileSyncEnginePostgres } from '@platform/sync-engine-shared/reconcile-sync-engine-postgres';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { appSchema } from '@product/app-shell-shared/app-schema';
import { release } from '../schema-snapshot.json';
import { APP_AUTH_SCHEMA } from './app-auth-provider';
import {
  declaredIndexClient,
  migrationDeadline,
  remainingMigrationMs,
} from './index-deadline';

export const releasedAppSchema = atSchemaRelease(appSchema, release);

export const DECLARED_SCHEMAS = [
  syncEngineServerSchema,
  outboxSchema,
  matchmakingSchema,
  releasedAppSchema,
  entityStoreSchema,
  kvSchema,
  APP_AUTH_SCHEMA,
] as const;

const ALL_DECLARED_TABLES = DECLARED_SCHEMAS.flatMap((schema) =>
  Object.keys(schema._declared.tables)
);

type PreloadedCatalog = Awaited<
  ReturnType<typeof readPostgresCatalogForTables>
>;

export type DeclaredSchemaDeps = {
  readonly sqlClient: SqlClient;
  readonly dbScope: PostgresDbScope;
  readonly logger: Logger;
  readonly skipAdvisoryLock?: boolean;
  readonly skipIndexReconcile?: boolean;
  readonly clock: Clock;
  readonly indexDeadline?: number;
};

type SchemaPass = {
  readonly sqlClient: SqlClient;
  readonly dbScope: PostgresDbScope;
  readonly logger: Logger;
  readonly alreadyInTransaction: boolean;
  readonly indexPhase: 'inline' | 'skip' | 'only';
  readonly preloadedCatalog?: PreloadedCatalog;
};

async function reconcileDeclaredSchemas(pass: SchemaPass): Promise<void> {
  const options = {
    dbScope: pass.dbScope,
    skipAdvisoryLock: true as const,
    alreadyInTransaction: pass.alreadyInTransaction,
    indexPhase: pass.indexPhase,
    skipStorageOptimizations: true,
    ...(pass.preloadedCatalog === undefined
      ? {}
      : { preloadedCatalog: pass.preloadedCatalog }),
  };
  pass.logger.info('reconciling sync-engine schema');
  await reconcileSyncEnginePostgres(pass.sqlClient, options);
  pass.logger.info('reconciling outbox schema');
  await reconcileOutboxPostgres(pass.sqlClient, options);
  await reconcilePostgresSchema(
    pass.sqlClient,
    matchmakingSchema,
    pass.dbScope,
    options
  );
  pass.logger.info('reconciling domain schema');
  await reconcilePostgresSchema(
    pass.sqlClient,
    releasedAppSchema,
    pass.dbScope,
    {
      skipAdvisoryLock: true,
      alreadyInTransaction: pass.alreadyInTransaction,
      indexPhase: pass.indexPhase,
      ...(pass.preloadedCatalog === undefined
        ? {}
        : { preloadedCatalog: pass.preloadedCatalog }),
    }
  );
  pass.logger.info('domain schema reconciled');
  await reconcileKvPostgres(pass.sqlClient, pass.logger, options);
  await reconcileEntityStorePostgres(pass.sqlClient, options);
}

async function readAllDeclaredCatalog(
  sqlClient: SqlClient,
  dbScope: PostgresDbScope
): Promise<PreloadedCatalog> {
  return readPostgresCatalogForTables(
    { query: (q) => sqlClient.query(q), dbScope },
    ALL_DECLARED_TABLES
  );
}

export async function assertDeclaredSchemasCurrent(
  deps: DeclaredSchemaDeps
): Promise<void> {
  const catalog = await readAllDeclaredCatalog(deps.sqlClient, deps.dbScope);
  for (const schema of DECLARED_SCHEMAS) {
    const declared = schema._declared;
    const slice = sliceCatalogForSchema(catalog, declared);
    const result = planServer(declared, slice);
    if (!result.ok) {
      const detail = result.drift
        .map((d) => `${d.path}: ${d.message}`)
        .join('\n');
      throw new Error(`live postgres schema drift: ${detail}`);
    }
    const pending = result.operations[0];
    if (pending !== undefined) {
      const target = 'table' in pending ? pending.table : pending.name;
      throw new Error(
        `live postgres schema drift: unexpected ${pending.kind} on ${target}`
      );
    }
  }
}

async function reconcileSchemas(deps: DeclaredSchemaDeps): Promise<void> {
  const indexPhase =
    deps.skipAdvisoryLock && deps.skipIndexReconcile ? 'inline' : 'skip';
  const pass = {
    dbScope: deps.dbScope,
    logger: deps.logger,
    indexPhase,
  } as const;
  if (deps.skipAdvisoryLock) {
    const preloadedCatalog = await readAllDeclaredCatalog(
      deps.sqlClient,
      deps.dbScope
    );
    await reconcileDeclaredSchemas({
      ...pass,
      sqlClient: deps.sqlClient,
      alreadyInTransaction: false,
      preloadedCatalog,
    });
    return;
  }
  await withReconcileLock(deps, async (tx) => {
    const preloadedCatalog = await readAllDeclaredCatalog(tx, deps.dbScope);
    await reconcileDeclaredSchemas({
      ...pass,
      sqlClient: tx,
      alreadyInTransaction: true,
      preloadedCatalog,
    });
  });
}

export function withReconcileLock<T>(
  deps: Pick<DeclaredSchemaDeps, 'sqlClient' | 'logger'>,
  work: (tx: SqlClient) => Promise<T>
): Promise<T> {
  return deps.sqlClient.transaction(async (tx) => {
    await tx.run(reconcileIsolationSql());
    await tx.run(lockTimeoutSql());
    deps.logger.info('acquiring reconcile advisory lock');
    await tx.run(reconcileLockSql());
    deps.logger.info('reconcile advisory lock acquired');
    return work(tx);
  });
}

export async function reconcileDeclaredIndexes(
  deps: DeclaredSchemaDeps
): Promise<void> {
  if (deps.skipAdvisoryLock && deps.skipIndexReconcile) return;
  const preloadedCatalog = await readAllDeclaredCatalog(
    deps.sqlClient,
    deps.dbScope
  );
  await reconcileDeclaredSchemas({
    sqlClient: deps.sqlClient,
    dbScope: deps.dbScope,
    logger: deps.logger,
    alreadyInTransaction: false,
    indexPhase: 'only',
    preloadedCatalog,
  });
  deps.logger.info('declared schema indexes reconciled');
}

export async function reconcileDeclaredPostgresSchemas(
  deps: DeclaredSchemaDeps
): Promise<void> {
  const { clock } = deps;
  const indexDeadline = deps.indexDeadline ?? migrationDeadline(clock);
  remainingMigrationMs(clock, indexDeadline);
  const sqlClient = declaredIndexClient(deps.sqlClient, clock, indexDeadline);
  const bounded = { ...deps, sqlClient };
  await reconcileSchemas(bounded);
  await reconcileDeclaredIndexes(bounded);
}

export async function deliverTables(tx: SqlClient, scope: PostgresDbScope) {
  if (scope.schema !== 'public')
    throw new Error('Expected the public delivery schema');
  const before = await readAllDeclaredCatalog(tx, scope);
  let changed = false;
  for (const schema of DECLARED_SCHEMAS) {
    if (await expandDeclaredTables(tx, schema._declared, before))
      changed = true;
  }
  if (!changed) return;
  const after = await readAllDeclaredCatalog(tx, scope);
  for (const schema of DECLARED_SCHEMAS) {
    const declared = schema._declared;
    const result = planServer(
      declared,
      sliceCatalogForSchema(after, declared),
      { operations: 'table' }
    );
    if (!result.ok || result.operations.length)
      throw new Error('Incomplete table expansion');
  }
}
