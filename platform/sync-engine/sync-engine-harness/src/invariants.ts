import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

import {
  TIGER_INVARIANTS,
  type TigerInvariant,
} from '@platform/sync-engine-shared/tiger-invariants';
import type { InvariantViolation } from './invariant-tracker';
import {
  checkCheckpointMonotonicPerScope,
  checkHealedQueueDrained,
  checkOptimisticMarkersHealed,
  checkPushSeqMonotonicPerTopic,
} from './invariant-tracker';

export function isClosedDatabaseError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /closed database|database has closed|already closed|database is closed/i.test(
    message
  );
}

export async function readOrElseWhenClosed<T>(
  read: () => Promise<T>,
  whenClosed: T
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (isClosedDatabaseError(error)) return whenClosed;
    throw error;
  }
}

export async function isDbOpen(db: SqlClient): Promise<boolean> {
  try {
    await db.query(sql<{ ok: number }>`SELECT 1 AS ok`);
    return true;
  } catch (error) {
    if (!isClosedDatabaseError(error)) throw error;
    return false;
  }
}

async function checkSeqMonotonicity(
  db: SqlClient
): Promise<InvariantViolation | null> {
  const rows = await db.query(sql<{
    client_id: string;
    seq: number;
  }>`
    SELECT client_id, seq FROM sync_engine_mutations
    WHERE deleted_at IS NULL
    GROUP BY client_id, seq
    HAVING COUNT(*) > 1 OR seq < 1 OR seq > 9007199254740991 OR seq IS NULL OR seq <> CAST(seq AS INTEGER)
    LIMIT 1
  `);
  const row = rows[0];
  return row === undefined
    ? null
    : {
        invariant: 'seq-monotonicity',
        detail: `client=${row.client_id} invalid or duplicate sequence ${row.seq}`,
      };
}

async function checkRejectedNotPending(
  db: SqlClient
): Promise<InvariantViolation | null> {
  const rows = await db.query(sql<{ mutation_id: string }>`
    SELECT r.mutation_id
    FROM sync_engine_write_rejections r
    INNER JOIN sync_engine_mutations m ON m.id = r.mutation_id
    WHERE r.deleted_at IS NULL
      AND m.deleted_at IS NULL
    LIMIT 1
  `);
  const row = rows[0];
  if (row === undefined) return null;
  return {
    invariant: 'permanent-vs-transient-verdicts',
    detail: `rejected mutation still pending: ${row.mutation_id}`,
  };
}

type Check = (
  tx: SqlClient,
  owner: SqlClient
) => Promise<InvariantViolation | null>;

const checks = {
  'seq-monotonicity': { phase: 'checkpoint', check: checkSeqMonotonicity },
  'permanent-vs-transient-verdicts': {
    phase: 'checkpoint',
    check: checkRejectedNotPending,
  },
  'push-seq-monotonic-per-topic': {
    phase: 'checkpoint',
    check: checkPushSeqMonotonicPerTopic,
  },
  'checkpoint-monotonic-per-scope': {
    phase: 'checkpoint',
    check: checkCheckpointMonotonicPerScope,
  },
  'optimistic-markers-healed-after-converge': {
    phase: 'healed',
    check: checkOptimisticMarkersHealed,
  },
  'healed-queue-drained': { phase: 'healed', check: checkHealedQueueDrained },
} satisfies Record<
  TigerInvariant,
  { phase: 'checkpoint' | 'healed'; check: Check }
>;

async function verify(
  tx: SqlClient,
  owner: SqlClient,
  phase: 'checkpoint' | 'healed'
): Promise<InvariantViolation | null> {
  for (const name of TIGER_INVARIANTS) {
    const rule = checks[name];
    if (rule.phase !== phase) continue;
    const violation = await rule.check(tx, owner);
    if (violation !== null) {
      if (violation.invariant !== name)
        throw new Error(`Invariant ${name} reported ${violation.invariant}`);
      return violation;
    }
  }
  return null;
}

export function checkClientFrameworkInvariants(
  db: SqlClient
): Promise<InvariantViolation | null> {
  return db.transaction(
    (tx) => verify(tx, db, 'checkpoint'),
    'read-only-snapshot'
  );
}

export function checkPostInSyncInvariants(
  db: SqlClient
): Promise<InvariantViolation | null> {
  return verify(db, db, 'healed');
}
