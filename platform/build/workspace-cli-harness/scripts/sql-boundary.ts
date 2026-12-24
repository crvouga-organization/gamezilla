import { sourceOwner } from './workspace-model';

const ENGINE_PREFIXES = [
  'pkgs/db-schema-',
  'pkgs/db-indexes-',
  'pkgs/sql-client-',
  'platform/sql/sql-shared/',
  'platform/sql/sql-harness/',
  'pkgs/sql-cli-',
  'pkgs/postgres-sqlite-compat-',
  'pkgs/postgres-emulates-',
  'pkgs/kv-postgres-',
  'platform/sync-engine/sync-engine-client/src/merge-upsert.ts',
  'platform/sync-engine/sync-engine-client/src/attach-push-held-rows.ts',
  'platform/sync-engine/sync-engine-client/src/optimistic-peer-rows.ts',
  'platform/sync-engine/sync-engine-shared/src/soft-delete.ts',
  'platform/sync-engine/sync-engine-shared/src/select-fanout-rows.ts',
  'platform/sync-engine/sync-engine-shared/src/managed-columns.ts',
  'platform/sync-engine/sync-engine-client/src/local-schema.ts',
  'platform/sync-engine/sync-engine-client/src/local-schema-migrate.ts',
  'platform/sync-engine/sync-engine-client/src/replay-savepoint.ts',
  'platform/sync-engine/sync-engine-server/src/process-mutations-batch.ts',
  'platform/sync-engine/sync-engine-harness/',
  'platform/outbox/outbox-shared/src/run-delivery.ts',
  'platform/observability/observability-cli-shared/src/db-hygiene.ts',
  'product/developer-tools/test-console-client/',
  'product/app-shell/app-shell-server/src/reconcile-',
  'product/app-shell/app-shell-server/src/ensure-pg-stat-statements.ts',
  'product/app-shell/app-shell-server/src/grant-obs-read.ts',
  'product/app-shell/app-shell-server/src/app-recovery.ts',
  'product/app-shell/app-shell-server/scripts/wipe-dev-db.ts',
  'product/developer-tools/test-world-harness/src/seed-rebuild-lock.ts',
  'product/developer-tools/test-world-harness/src/stack-lock.ts',
  'platform/build/dev-owner-server/src/dev-owner-supervisor.ts',
  'product/infrastructure/observability-cli-server/src/production-diagnostics-io.ts',
  'platform/observability/observability-cli-shared/src/sql-pg-stats.ts',
  'apps/stack/scripts/emulates-sqlite.ts',
  'platform/build/workspace-cli-harness/scripts/local-verify-lease.ts',
  'product/developer-tools/release-gate-harness/scripts/mobile-setup/progress.ts',
  'product/billing/billing-harness/tests/billing-convergence-system.ts',
  'product/billing/billing-server/tests/external-account-sql.ts',
  'product/play/game-matchmaking-client/tests/multiplayer-presentation-fixture.tsx',
  'product/play/game-puzzle-client/tests/content-pack-choice-hydration.test.tsx',
  'product/play/game-puzzle-client/tests/slow-local-engine.tsx',
  'product/play/game-puzzle-shared/tests/exhausted-puzzle-activity-order.test.ts',
  'product/play/game-puzzle-shared/tests/puzzle-window-selection.test.ts',
  'product/infrastructure/infra-server/tests/restore-copy-integrity.test.ts',
  'product/profile/profile-harness/tests/username-claim.property.test.ts',
  'product/profile/profile-harness/tests/username-integrity.test.ts',
  'platform/device/device-capacitor-client/tests/wall-capacitor-sqlite.test.ts',
  'platform/matchmaking/matchmaking-harness/src/store.ts',
  'platform/matchmaking/matchmaking-harness/tests/schema-drift.test.ts',
  'product/app-shell/app-shell-server/tests/migrate-legacy-integer-width.test.ts',
  'product/infrastructure/infra-database-server/',
  'product/infrastructure/infra-server/scripts/restore-drill.ts',
  'product/games/chess/chess-puzzle-server/src/defer-indexes.ts',
  'product/games/chess/chess-puzzle-server/src/fast-path.ts',
  'product/permissions/permissions-shared/src/tables.ts',
  'product/puzzles/puzzle-catalogue-server/src/catalogue-load-lock.ts',
  'product/play/game-puzzle-harness/src/example-app-convergence.ts',
  'product/play/game-session-harness/src/private-setup-observation.ts',
  'product/app-shell/app-root-server/tests/scheduled-outbox-round-postgres.test.ts',
  'product/app-shell/app-root-server/tests/outbox-service-targets.test.ts',
  'product/play/game-puzzle-shared/tests/next-puzzle-selection.test.ts',
  'product/app-shell/app-shell-server/tests/emulates-reconcile.contract.test.ts',
] as const;

export function isEngineSqlPath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  return ENGINE_PREFIXES.some((prefix) => normalized.includes(prefix));
}

export function isFixtureSqlPath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  if (normalized.includes('/tests/')) return true;
  if (/\.(test|stories|example)\.[cm]?[jt]sx?$/.test(normalized)) return true;
  return sourceOwner(normalized)?.layer === 'harness';
}

export const SQL_ENGINE_PREFIXES: readonly string[] = ENGINE_PREFIXES;
