import { createHash } from 'node:crypto';
import type { Clock } from '@platform/clock-shared/types';
import { createPostgresPort } from '@platform/db-indexes-postgres-shared/create-postgres-port';
import { renderDropRetiredDeclaredIndexSql } from '@platform/db-indexes-postgres-shared/render-ddl';
import type { WorkloadManifest } from '@platform/db-indexes-shared/types';
import { ensureMonthlyPartitionsForPolicies } from '@platform/db-schema-postgres-shared/monthly-partitions';
import { KvImplPostgres } from '@platform/kv-postgres-shared/impl-postgres';
import { applyKvStorageOptimizations } from '@platform/kv-postgres-shared/postgres-storage-knobs';
import type { Logger } from '@platform/logger-shared/logger';
import { installPostgresSqliteCompat } from '@platform/postgres-sqlite-compat-shared/install';
import { ensurePostgresSchema } from '@platform/sql-client-postgres-shared/ensure-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { join, raw, sql } from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { queueLegacyExportCleanup } from '@product/account-privacy-server/export-cleanup';
import { EPHEMERAL_MONTHLY_PARTITION_POLICIES } from '@product/infra-storage-shared/ephemeral-partitions';
import { APP_AUTH_PROVIDER } from './app-auth-provider';
import { extractAppWorkload } from './app-workload';
import {
  ensurePgStatStatements,
  resetPgStatStatements,
} from './ensure-pg-stat-statements';
import { grantObsRead } from './grant-obs-read';
import {
  declaredIndexClient,
  migrationDeadline,
  remainingMigrationMs,
} from './index-deadline';
import {
  indexReconcileFingerprint,
  reconcileIndexesWhenDue,
} from './index-reconcile-record';
import {
  assertDeclaredSchemasCurrent,
  DECLARED_SCHEMAS,
  reconcileDeclaredPostgresSchemas,
} from './reconcile-declared-schemas';
import { releaseKvKey } from './release-kv-keys';
import { runMigrateIndexReconcile } from './run-migrate-index-reconcile';

const SCHEMA_RECONCILE_KEY = releaseKvKey('release/schema-reconcile');
const SCHEMA_FINGERPRINT_FIELD = releaseKvKey('release/schema-fingerprint');
const SCHEMA_MODE_FIELD = releaseKvKey('release/schema-mode');
const EXPORT_CLEANUP_KEY = releaseKvKey('release/failed-export-cleanup');
const EXPORT_CLEANUP_QUEUED = releaseKvKey(
  'release/failed-export-cleanup-queued'
);
const STATS_RESET_KEY = releaseKvKey('release/pg-stat-statements-reset');
const STATS_RESET_FIELD = releaseKvKey('release/pg-stat-statements-reset-done');

export const RETIRED_DECLARED_INDEX_NAMES: readonly string[] = [
  'ix_entity_store_4f779b6968bfb79a',
  'ix_chess_puzzles_9f3005d7dd0f5330',
  'ix_chess_puzzles_54b92e9729410f06',
  'ix_chess_puzzles_dbcdeb483a16a5cb',
  'ix_chess_puzzle_rating_events_723d68c097ebab5d',
  'ix_chess_puzzle_rating_events_e3b29be5aaf3aa7b',
  'ix_puzzle_content_attempts_4ca3c5249b5e6fb0',
  'ix_puzzle_content_attempts_3f1db67dced56130',
  'ix_puzzle_content_completions_7e85c28d249a6ae6',
  'ix_puzzle_content_documents_297980560a208fce',
  'ix_puzzle_content_drafts_5a2e211fc6698789',
  'ix_puzzle_content_drafts_ee196d4854abcb4c',
  'ix_puzzle_content_positions_c63a0984f03f1576',
  'ix_puzzle_content_publications_905e0a0b98a5810a',
  'ix_puzzle_content_revisions_063b8045e3f78df3',
  'ix_puzzle_content_pack_items_5a29b1c89fca2a32',
  'ix_outbox_events_989100b1fc57d2d4',
  'ix_spaces_2a0b801ef4289506',
  'ix_spaces_27e6be4391f8791e',
  'ix_spaces_42a6a05a1feba582',
  'ix_sync_engine_observability_events_38c238269af4cb51',
  'ix_outbox_events_1a432e0e83fb5243',
  'ix_sync_engine_observability_events_bf8f5bc8a0379a24',
  'ix_sync_engine_observability_events_6163a130fc64eacb',
  'ix_sync_engine_observability_events_4a584ee5074095f1',
  'ix_sync_engine_observability_events_9b832b16c59555b8',
  'ix_billing_subscriptions_5670407af613537d',
  'ix_population_live_sessions_65e6949467ea3069',
  'ix_chess_multiplayer_games_cd79b41d168dad6f',
  'ix_chess_multiplayer_games_b42de6cdfe0e3bb0',
  'ix_chess_multiplayer_games_e3ce089e693e1f96',
  'ix_chess_multiplayer_games_1df7f4af91475a2c',
  'ix_chess_puzzle_interactions_a345e137e3364fe3',
];

export type ReconcilePostgresDeps = {
  sqlClient: SqlClient;
  logger: Logger;
  dbScope: PostgresDbScope;
  skipAdvisoryLock?: boolean;
  skipSqliteCompat?: boolean;
  skipIndexReconcile?: boolean;
  reuseRecentIndexReconcile?: boolean;
  clock: Clock;
  indexDeadline?: number;
  createId?: CreateId;
};

function schemaReconcileFingerprint(deps: ReconcilePostgresDeps): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        version: 'v2',
        schema: deps.dbScope.schema,
        skipSqliteCompat: Boolean(deps.skipSqliteCompat),
        retiredIndexes: RETIRED_DECLARED_INDEX_NAMES,
        schemas: DECLARED_SCHEMAS.map((schema) => schema.snapshot()),
      })
    )
    .digest('hex');
}

async function retireDeclaredObsoleteIndexes(
  sqlClient: SqlClient,
  logger: Logger,
  dbScope: PostgresDbScope
): Promise<void> {
  const existing = await sqlClient.query<{ indexname: string }>(sql`
    SELECT ic.relname AS indexname
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_namespace n ON n.oid = ic.relnamespace
    WHERE n.nspname = ${dbScope.schema}
      AND NOT i.indisunique AND NOT i.indisprimary
      AND ic.relname IN (${join([...RETIRED_DECLARED_INDEX_NAMES])})
  `);
  const present = new Set(existing.map((row) => row.indexname));
  await mapSqlPerTable(
    RETIRED_DECLARED_INDEX_NAMES.filter((name) => present.has(name)),
    async (name) => {
      await sqlClient.run(raw(renderDropRetiredDeclaredIndexSql(name, true)));
      logger.info('retired obsolete declared index', { index: name });
    }
  );
}

async function shouldSkipFullReconcile(
  deps: ReconcilePostgresDeps,
  fingerprint: string
): Promise<{ readonly skip: boolean; readonly kv: KvImplPostgres | null }> {
  if (deps.skipAdvisoryLock) return { skip: false, kv: null };
  const kv = await KvImplPostgres.open({
    sqlClient: deps.sqlClient,
    logger: deps.logger,
    now: deps.clock.now,
    skipReconcileIfPresent: true,
  });
  const stored = await kv.get(SCHEMA_RECONCILE_KEY);
  const recordedFp = stored?.[SCHEMA_FINGERPRINT_FIELD];
  const recordedMode = stored?.[SCHEMA_MODE_FIELD];
  const skip =
    recordedFp === fingerprint &&
    (recordedMode === 'full' || deps.skipIndexReconcile === true);
  return { skip, kv };
}

async function reconcileWorkloadIndexes(
  deps: ReconcilePostgresDeps,
  workload?: WorkloadManifest
): Promise<void> {
  if (deps.skipIndexReconcile) return;
  if (deps.createId === undefined) {
    throw new Error(
      'reconcilePostgres: createId required when index reconcile is enabled'
    );
  }
  const deadlineAt = deps.indexDeadline ?? migrationDeadline(deps.clock);
  remainingMigrationMs(deps.clock, deadlineAt);
  const manifest = workload ?? (await extractAppWorkload());
  const db = createPostgresPort(deps.sqlClient, {
    clock: deps.clock,
    dbScope: deps.dbScope,
  });
  await runMigrateIndexReconcile({
    manifest,
    db,
    clock: deps.clock,
    logger: deps.logger,
    leaseOwner: `migrate-${deps.createId()}`,
    deadlineAt,
  });
}

export async function reconcileWorkloadIndexesWhenDue(
  deps: ReconcilePostgresDeps
): Promise<'reconciled' | 'unchanged'> {
  const clock = deps.clock;
  const indexDeadline = deps.indexDeadline ?? migrationDeadline(clock);
  remainingMigrationMs(clock, indexDeadline);
  await retireDeclaredObsoleteIndexes(
    declaredIndexClient(deps.sqlClient, clock, indexDeadline),
    deps.logger,
    deps.dbScope
  );
  return reconcileDueWorkload({ ...deps, indexDeadline });
}

async function reconcileDueWorkload(
  deps: ReconcilePostgresDeps & { indexDeadline: number }
): Promise<'reconciled' | 'unchanged'> {
  const { clock, indexDeadline } = deps;
  const manifest = await extractAppWorkload();
  const fingerprint = indexReconcileFingerprint(
    manifest,
    schemaReconcileFingerprint(deps)
  );
  const store = await KvImplPostgres.open({
    sqlClient: declaredIndexClient(deps.sqlClient, clock, indexDeadline),
    logger: deps.logger,
    now: clock.now,
    skipReconcileIfPresent: true,
  });
  return reconcileIndexesWhenDue({
    store,
    fingerprint,
    nowMs: clock.now(),
    reconcile: () => reconcileWorkloadIndexes(deps, manifest),
  });
}

export async function reconcilePostgres(
  deps: ReconcilePostgresDeps
): Promise<void> {
  const skipIndexReconcile =
    deps.skipIndexReconcile ?? deps.skipAdvisoryLock ?? false;
  const { clock } = deps;
  const indexDeadline = deps.indexDeadline ?? migrationDeadline(clock);
  remainingMigrationMs(clock, indexDeadline);
  const workload = { ...deps, skipIndexReconcile, indexDeadline };
  const resolved = {
    ...workload,
    sqlClient: declaredIndexClient(deps.sqlClient, clock, indexDeadline),
  };
  const reconcileIndexes =
    resolved.reuseRecentIndexReconcile && !skipIndexReconcile
      ? reconcileDueWorkload
      : reconcileWorkloadIndexes;
  await ensurePostgresSchema(resolved.sqlClient, resolved.dbScope);
  const fingerprint = schemaReconcileFingerprint(resolved);
  const check = await shouldSkipFullReconcile(resolved, fingerprint);
  if (check.skip) {
    await assertDeclaredSchemasCurrent(resolved);
    resolved.logger.info(
      'postgres schema fingerprint unchanged; skipping schema build'
    );
    await retireDeclaredObsoleteIndexes(
      resolved.sqlClient,
      resolved.logger,
      resolved.dbScope
    );
  } else {
    await rebuildDeclaredSchema(resolved, workload, fingerprint, check.kv);
    await assertDeclaredSchemasCurrent(resolved);
  }
  await reconcileIndexes(workload);
  await ensureMonthlyPartitionsForPolicies(
    resolved.sqlClient,
    EPHEMERAL_MONTHLY_PARTITION_POLICIES,
    {
      nowMs: resolved.clock.now(),
      schema: resolved.dbScope.schema,
      logger: resolved.logger,
    }
  );
  await resetStatementStatsOnce(resolved, check.kv);
  await recoverFailedExportsOnce(resolved, check.kv);
}

async function recoverFailedExportsOnce(
  deps: ReconcilePostgresDeps,
  kv: KvImplPostgres | null
) {
  const { createId, clock, sqlClient } = deps;
  if (!kv || !createId) return;
  const record = await kv.get(EXPORT_CLEANUP_KEY);
  if (record?.[EXPORT_CLEANUP_QUEUED] === true) return;
  const queued = await queueLegacyExportCleanup(sqlClient, {
    createId,
    now: () => new Date(clock.now()),
  });
  if (queued)
    await kv.put(EXPORT_CLEANUP_KEY, { [EXPORT_CLEANUP_QUEUED]: true });
}

async function rebuildDeclaredSchema(
  resolved: ReconcilePostgresDeps,
  workload: ReconcilePostgresDeps,
  fingerprint: string,
  kv: KvImplPostgres | null
): Promise<void> {
  if (!resolved.skipSqliteCompat) {
    await installPostgresSqliteCompat({ sqlClient: resolved.sqlClient });
  }
  await reconcileDeclaredPostgresSchemas(workload);
  await retireDeclaredObsoleteIndexes(
    resolved.sqlClient,
    resolved.logger,
    resolved.dbScope
  );
  await applyKvStorageOptimizations(resolved.sqlClient, resolved.logger, {
    allowTemporarilyUnavailableTable: true,
  });
  await APP_AUTH_PROVIDER.reconcilePostgres?.({
    sqlClient: resolved.sqlClient,
    dbScope: resolved.dbScope,
  });
  await ensurePgStatStatements(resolved);
  await grantObsRead(resolved.sqlClient, resolved.logger);
  if (kv !== null) {
    await assertDeclaredSchemasCurrent(resolved);
    await kv.put(SCHEMA_RECONCILE_KEY, {
      [SCHEMA_FINGERPRINT_FIELD]: fingerprint,
      [SCHEMA_MODE_FIELD]: resolved.skipIndexReconcile ? 'schema' : 'full',
    });
  }
}

async function resetStatementStatsOnce(
  deps: ReconcilePostgresDeps,
  kv: KvImplPostgres | null
): Promise<void> {
  if (deps.skipAdvisoryLock || kv === null) return;
  const stored = await kv.get(STATS_RESET_KEY);
  if (stored?.[STATS_RESET_FIELD] === true) return;
  await resetPgStatStatements(deps);
  await kv.put(STATS_RESET_KEY, { [STATS_RESET_FIELD]: true });
}
