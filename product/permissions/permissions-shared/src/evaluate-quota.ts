import type { Decision } from '@platform/policy-shared/decision';
import { decideQuota, quotaWindowOf } from '@platform/policy-shared/decision';
import { policyAt } from '@platform/policy-shared/policy';
import { resolveSubject } from '@platform/policy-shared/resolve';
import sql from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import { sqlWindowStartIso, unitsSince } from './ledger-time';
import type { AccessIdentity, AccessReader } from './read-access';
import { readAccess } from './read-access';

export type QuotaLedgerRow = {
  readonly idempotency_key: unknown;
  readonly amount: unknown;
  readonly consumed_at: unknown;
};

type LedgerWindow = {
  readonly ownerId: string;
  readonly quota: string;
  readonly windowStartIso?: string;
};

type UsageRow = Pick<QuotaLedgerRow, 'amount' | 'consumed_at'>;

function isQuotaLedgerRows(value: unknown): value is readonly QuotaLedgerRow[] {
  return Array.isArray(value);
}

function quotaLedgerQuery(args: LedgerWindow) {
  if (args.windowStartIso !== undefined) {
    return sql<Record<string, unknown>>`
      SELECT idempotency_key, amount, consumed_at
      FROM permissions_quota_ledger
      WHERE owner_id = ${args.ownerId}
        AND quota = ${args.quota}
        AND deleted_at IS NULL
        AND consumed_at >= ${args.windowStartIso}
    `;
  }
  return sql<Record<string, unknown>>`
    SELECT idempotency_key, amount, consumed_at
    FROM permissions_quota_ledger
    WHERE owner_id = ${args.ownerId}
      AND quota = ${args.quota}
      AND deleted_at IS NULL
  `;
}

export function readQuotaLedgerRows(
  db: AccessReader,
  args: LedgerWindow
): Promise<readonly QuotaLedgerRow[]> {
  return rememberRead(
    db,
    `permissions-quota-ledger:${JSON.stringify([args.ownerId, args.quota, args.windowStartIso])}`,
    async () => {
      const rows = await db.query(quotaLedgerQuery(args));
      return rows.map((row) => ({
        idempotency_key: row['idempotency_key'],
        amount: row['amount'],
        consumed_at: row['consumed_at'],
      }));
    },
    isQuotaLedgerRows
  );
}

function usageQuery(args: LedgerWindow) {
  if (args.windowStartIso !== undefined) {
    return sql<Record<string, unknown>>`
      SELECT amount, consumed_at
      FROM permissions_quota_ledger
      WHERE owner_id = ${args.ownerId}
        AND quota = ${args.quota}
        AND deleted_at IS NULL
        AND consumed_at >= ${args.windowStartIso}
    `;
  }
  return sql<Record<string, unknown>>`
    SELECT amount, consumed_at
    FROM permissions_quota_ledger
    WHERE owner_id = ${args.ownerId}
      AND quota = ${args.quota}
      AND deleted_at IS NULL
  `;
}

export function readQuotaUsage(
  db: AccessReader,
  args: LedgerWindow
): Promise<readonly UsageRow[]> {
  return rememberRead(
    db,
    `permissions-quota-usage:${JSON.stringify([args.ownerId, args.quota, args.windowStartIso])}`,
    async () => {
      const rows = await db.query(usageQuery(args));
      return rows.map((row) => ({
        amount: row['amount'],
        consumed_at: row['consumed_at'],
      }));
    },
    (value): value is readonly UsageRow[] => Array.isArray(value)
  );
}

const DAY_MS = 86_400_000;

type Evaluation = {
  readonly identity: AccessIdentity;
  readonly quota: string;
  readonly nowMs: number;
  readonly clientAtMs: number;
  readonly chargedAtMs?: number;
  readonly amount: number;
  readonly confirmedAtMs?: number | null;
};

async function evaluate<Row extends UsageRow>(
  db: AccessReader,
  args: Evaluation,
  readRows: (db: AccessReader, window: LedgerWindow) => Promise<readonly Row[]>
): Promise<{ readonly decision: Decision; readonly ledger: readonly Row[] }> {
  const countedAtMs = args.chargedAtMs ?? args.nowMs;
  const dayStartMs = Math.floor(countedAtMs / DAY_MS) * DAY_MS;
  const [access, dayLedger] = await Promise.all([
    readAccess(db, args.identity, args.nowMs, args.confirmedAtMs),
    readRows(db, {
      ownerId: args.identity.actorId,
      quota: args.quota,
      windowStartIso: sqlWindowStartIso(dayStartMs),
    }),
  ]);
  const policy = policyAt(access.policy, args.clientAtMs);
  const subject = resolveSubject(policy, access.facts);
  const window = quotaWindowOf(policy, subject, args.quota, {
    nowMs: countedAtMs,
  });
  const ledger =
    window !== undefined && window.startMs < dayStartMs
      ? await readRows(db, {
          ownerId: args.identity.actorId,
          quota: args.quota,
          ...(window.startMs > 0
            ? { windowStartIso: sqlWindowStartIso(window.startMs) }
            : {}),
        })
      : dayLedger;
  const used = window === undefined ? 0 : unitsSince(ledger, window.startMs);
  return {
    decision: decideQuota(policy, subject, args.quota, {
      used,
      nowMs: countedAtMs,
      amount: args.amount,
    }),
    ledger,
  };
}

export function evaluateQuotaWithLedger(db: AccessReader, args: Evaluation) {
  return evaluate(db, args, readQuotaLedgerRows);
}

export async function evaluateQuota(
  db: AccessReader,
  args: Evaluation
): Promise<Decision> {
  return (await evaluate(db, args, readQuotaUsage)).decision;
}
