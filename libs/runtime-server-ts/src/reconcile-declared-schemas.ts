// @sql-vendor-ok
import { appSchema } from '@libs/runtime-shared-ts/app-schema';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  readPostgresCatalogForTables,
  reconcileIsolationSql,
  reconcileLockSql,
  sliceCatalogForSchema,
} from '@pkgs/db-schema-postgres-shared-ts/catalog';
import { lockTimeoutSql } from '@pkgs/db-schema-postgres-shared-ts/locked-table-phase';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { planServer } from '@pkgs/db-schema-root-shared-ts/plan-server';
import { reconcileEntityStorePostgres } from '@pkgs/entity-store-shared-ts/reconcile-postgres';
import { entityStoreSchema } from '@pkgs/entity-store-shared-ts/tables';
import { reconcileKvPostgres } from '@pkgs/kv-postgres-shared-ts/reconcile-postgres';
import { kvSchema } from '@pkgs/kv-root-shared-ts/tables';
import type { Logger } from '@pkgs/logger-shared-ts/logger';
import { matchmakingSchema } from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import { outboxSchema } from '@pkgs/outbox-shared-ts/tables';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { reconcileSyncEnginePostgres } from '@pkgs/sync-engine-shared-ts/reconcile-sync-engine-postgres';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { APP_AUTH_SCHEMA } from './app-auth-provider';
import {
  declaredIndexClient,
  migrationDeadline,
  remainingMigrationMs,
} from './index-deadline';

export const DECLARED_SCHEMAS = [
  syncEngineServerSchema,
  outboxSchema,
  matchmakingSchema,
  appSchema,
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
  await reconcilePostgresSchema(pass.sqlClient, appSchema, pass.dbScope, {
    skipAdvisoryLock: true,
    alreadyInTransaction: pass.alreadyInTransaction,
    indexPhase: pass.indexPhase,
    ...(pass.preloadedCatalog === undefined
      ? {}
      : { preloadedCatalog: pass.preloadedCatalog }),
  });
  pass.logger.info('domain schema reconciled');
  await reconcileKvPostgres(pass.sqlClient, pass.logger, options);
  await reconcileEntityStorePostgres(pass.sqlClient, options);
}

function readAllDeclaredCatalog(
  sqlClient: SqlClient,
  dbScope: PostgresDbScope
): Promise<PreloadedCatalog> {
  return new Promise<PreloadedCatalog>((resolve) => {
    resolve(
      readPostgresCatalogForTables(
        { query: (q) => sqlClient.query(q), dbScope },
        ALL_DECLARED_TABLES
      )
    );
  });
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

async function reconcileDeclaredIndexes(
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
