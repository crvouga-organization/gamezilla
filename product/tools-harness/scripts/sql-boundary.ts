const ENGINE_PREFIXES = [
  'platform/db-schema-',
  'platform/db-indexes-',
  'platform/sql-client-',
  'platform/sql-shared/',
  'platform/sql-harness/',
  'platform/sql-cli-',
  'platform/postgres-sqlite-compat-',
  'platform/postgres-emulates-',
  'platform/kv-postgres-',
  'platform/sync-engine-client/src/merge-upsert.ts',
  'platform/sync-engine-client/src/attach-push-held-rows.ts',
  'platform/sync-engine-client/src/optimistic-peer-rows.ts',
  'platform/sync-engine-shared/src/soft-delete.ts',
  'platform/sync-engine-shared/src/select-fanout-rows.ts',
  'platform/sync-engine-shared/src/managed-columns.ts',
  'platform/sync-engine-client/src/local-schema.ts',
  'platform/sync-engine-client/src/local-schema-migrate.ts',
  'platform/sync-engine-client/src/replay-savepoint.ts',
  'platform/sync-engine-server/src/process-mutations-batch.ts',
  'platform/sync-engine-harness/',
  'platform/outbox-shared/src/run-delivery.ts',
  'platform/observability-cli-shared/src/db-hygiene.ts',
  'platform/harness-console-client/',
  'product/runtime-server/src/reconcile-',
  'product/runtime-server/src/ensure-pg-stat-statements.ts',
  'product/runtime-server/src/grant-obs-read.ts',
  'product/runtime-server/src/app-recovery.ts',
  'product/runtime-server/scripts/wipe-dev-db.ts',
  'product/app-harness/src/seed-rebuild-lock.ts',
  'product/app-harness/src/stack-lock.ts',
  'platform/dev-owner-server/src/dev-owner-supervisor.ts',
  'platform/observability-cli-server/src/production-diagnostics-io.ts',
  'platform/observability-cli-shared/src/sql-pg-stats.ts',
  'apps/product/scripts/emulates-sqlite.ts',
  'product/tools-harness/scripts/local-verify-lease.ts',
  'product/tools-harness/scripts/mobile-setup/progress.ts',
  'product/billing-harness/tests/billing-convergence-system.ts',
  'product/billing-server/tests/external-account-sql.ts',
  'product/game-matchmaking-client/tests/multiplayer-presentation-fixture.tsx',
  'product/game-puzzle-client/tests/content-pack-choice-hydration.test.tsx',
  'product/game-puzzle-client/tests/slow-local-engine.tsx',
  'product/game-puzzle-shared/tests/exhausted-puzzle-activity-order.test.ts',
  'product/game-puzzle-shared/tests/puzzle-window-selection.test.ts',
  'product/infra-server/tests/restore-copy-integrity.test.ts',
  'product/profile-harness/tests/username-claim.property.test.ts',
  'product/profile-harness/tests/username-integrity.test.ts',
  'platform/device-capacitor-client/tests/wall-capacitor-sqlite.test.ts',
  'platform/matchmaking-harness/src/store.ts',
  'platform/matchmaking-harness/tests/schema-drift.test.ts',
  'product/runtime-server/tests/migrate-legacy-integer-width.test.ts',
  'product/db-server/',
  'product/infra-server/scripts/restore-drill.ts',
  'product/chess-puzzle-server/src/defer-indexes.ts',
  'product/chess-puzzle-server/src/fast-path.ts',
  'product/permissions-shared/src/tables.ts',
  'product/game-puzzle-server/src/catalogue-load-lock.ts',
  'product/game-puzzle-harness/src/example-app-convergence.ts',
  'product/game-session-harness/src/private-setup-observation.ts',
  'product/app-server/tests/scheduled-outbox-round-postgres.test.ts',
  'product/app-server/tests/outbox-service-targets.test.ts',
  'product/game-puzzle-shared/tests/next-puzzle-selection.test.ts',
  'product/runtime-server/tests/emulates-reconcile.contract.test.ts',
] as const;

export function isEngineSqlPath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  return ENGINE_PREFIXES.some((prefix) => normalized.includes(prefix));
}

export function isFixtureSqlPath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  if (normalized.includes('/tests/')) return true;
  if (/\.(test|stories|example)\.[cm]?[jt]sx?$/.test(normalized)) return true;
  return normalized.split('/').some((part) => part.includes('harness'));
}

export const SQL_ENGINE_PREFIXES: readonly string[] = ENGINE_PREFIXES;
