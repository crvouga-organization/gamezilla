import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import { IndexTimeoutResetError } from '@pkgs/db-indexes-postgres-shared-ts/index-timeout';
import {
  MIGRATE_RECONCILE_CONFIG,
  resolveConfig,
} from '@pkgs/db-indexes-root-shared-ts/config';
import { reconcileIndexes } from '@pkgs/db-indexes-root-shared-ts/reconcile';
import type {
  DbPort,
  ReconcileReport,
  WorkloadManifest,
} from '@pkgs/db-indexes-root-shared-ts/types';
import type { Logger } from '@pkgs/logger-shared-ts/logger';
import { remainingMigrationMs } from './index-deadline';

const MAX_MIGRATE_RECONCILE_ROUNDS = 64;

export type RunMigrateIndexReconcileArgs = {
  readonly manifest: WorkloadManifest;
  readonly db: DbPort;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly leaseOwner: string;
  readonly deadlineMs?: number;
  readonly deadlineAt?: number;
  readonly maxRounds?: number;
};

type RoundProgress = {
  readonly desired: number;
  readonly completed: number;
  readonly deferred: number;
  readonly remaining: number;
  readonly notes: readonly string[];
};

const NO_PROGRESS: RoundProgress = {
  desired: 0,
  completed: 0,
  deferred: 0,
  remaining: 0,
  notes: [],
};

function progressOf(report: ReconcileReport): RoundProgress {
  return {
    desired: report.plan.desired.length,
    completed: report.completed.length,
    deferred: report.deferred.length,
    remaining: report.remaining.length,
    notes: report.notes,
  };
}

function assertNoFailures(report: ReconcileReport): void {
  if (report.failed.length === 0) return;
  const reasons = report.failed
    .map((f) => `${f.action.name}: ${f.reason}`)
    .join('; ');
  throw new Error(
    `autoidx reconcile failed (${String(report.failed.length)} action(s)): ${reasons}`
  );
}

function isSettled(report: ReconcileReport): boolean {
  return report.remaining.length === 0 && report.deferred.length === 0;
}

function assertProgressed(report: ReconcileReport): void {
  if (report.completed.length > 0) return;
  if (report.leaseHeldElsewhere) {
    throw new Error(
      'autoidx reconcile skipped: another reconciler holds the index lease (a concurrent migrate is running); rerun once it finishes'
    );
  }
  if (report.deferred.length > 0) {
    const deferred = report.deferred
      .map((a) => `${a.kind} ${a.name}`)
      .join(', ');
    throw new Error(
      `autoidx reconcile stuck with deferred actions and no progress: ${deferred}`
    );
  }
  throw new Error(
    `autoidx reconcile made no progress with remaining=${String(report.remaining.length)}`
  );
}

function assertArgs(args: RunMigrateIndexReconcileArgs): void {
  const manifest: unknown = args.manifest;
  const db: unknown = args.db;
  const clock: unknown = args.clock;
  assert.ok(manifest !== undefined, 'manifest required');
  assert.ok(db !== undefined, 'db required');
  assert.ok(clock !== undefined, 'clock required');
}

function assertUnfinished(maxRounds: number, progress: RoundProgress): never {
  throw new Error(
    `autoidx reconcile did not finish after ${String(maxRounds)} rounds ` +
      `(desired=${String(progress.desired)} remaining=${String(progress.remaining)} ` +
      `deferred=${String(progress.deferred)})`
  );
}

function guardedPort(db: DbPort, deadline: number): DbPort {
  let fatal: IndexTimeoutResetError | undefined;
  return {
    introspectIndexes: () => db.introspectIndexes(),
    introspectTables: () => db.introspectTables(),
    readIndexUsage: () => db.readIndexUsage(),
    readOwnedMeta: () => db.readOwnedMeta(),
    writeOwnedMeta: (m) => db.writeOwnedMeta(m),
    evaluateCandidates: (statements, candidates) =>
      db.evaluateCandidates(statements, candidates),
    parseStatement: (statement) => db.parseStatement(statement),
    holdReconcileLease: (owner, ttlMs) => db.holdReconcileLease(owner, ttlMs),
    async releaseReconcileLease(owner) {
      try {
        await db.releaseReconcileLease(owner);
      } catch (error) {
        throw fatal ?? error;
      }
    },
    async execute(action, roundDeadline) {
      const result = await db.execute(
        action,
        Math.min(roundDeadline, deadline)
      );
      if (result.status === 'crashed') {
        const reason = result.reason?.replace(
          /^session timeout reset failed: /,
          ''
        );
        fatal = new IndexTimeoutResetError([
          reason ?? 'index connection cannot be reused',
        ]);
        throw fatal;
      }
      return result;
    },
  };
}

export async function runMigrateIndexReconcile(
  args: RunMigrateIndexReconcileArgs
): Promise<void> {
  assertArgs(args);
  const migrateConfig = resolveConfig(MIGRATE_RECONCILE_CONFIG);
  const deadlineMs = args.deadlineMs ?? migrateConfig.defaultDeadlineMs;
  assert.ok(Number.isFinite(deadlineMs) && deadlineMs > 0, 'deadlineMs > 0');
  const deadline = Math.min(
    args.clock.now() + deadlineMs,
    args.deadlineAt ?? Infinity
  );
  const db = guardedPort(args.db, deadline);
  const maxRounds = args.maxRounds ?? MAX_MIGRATE_RECONCILE_ROUNDS;
  assert.ok(maxRounds >= 1, 'maxRounds >= 1');

  let progress = NO_PROGRESS;
  for (let attempt = 0; attempt < maxRounds; attempt += 1) {
    const report = await reconcileIndexes({
      leaseOwner: args.leaseOwner,
      manifest: args.manifest,
      db,
      clock: args.clock,
      config: MIGRATE_RECONCILE_CONFIG,
      deadlineMs: remainingMigrationMs(args.clock, deadline),
    });
    remainingMigrationMs(args.clock, deadline);
    progress = progressOf(report);
    assertNoFailures(report);
    if (isSettled(report)) {
      args.logger.info('autoidx reconcile complete', {
        rounds: attempt + 1,
        ...progress,
      });
      return;
    }
    assertProgressed(report);
  }
  assertUnfinished(maxRounds, progress);
}
