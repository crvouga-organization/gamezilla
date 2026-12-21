import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import {
  decideQuota,
  quotaWindowOf,
} from '@pkgs/permissions-shared-ts/decision';
import { policyAt } from '@pkgs/permissions-shared-ts/policy';
import { resolveSubject } from '@pkgs/permissions-shared-ts/resolve';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { rememberRead } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { unitsSince } from './ledger-time';
import type { AccessIdentity, AccessReader } from './read-access';
import { readAccess } from './read-access';

type LedgerUsageRow = Record<string, unknown>;

function isLedgerUsageRows(value: unknown): value is LedgerUsageRow[] {
  return Array.isArray(value);
}

export function readQuotaLedgerRows(
  db: AccessReader,
  ownerId: string,
  quota: string
): Promise<LedgerUsageRow[]> {
  return rememberRead(
    db,
    `permissions-quota-ledger:${ownerId}:${quota}`,
    () =>
      db.query(sql<LedgerUsageRow>`
        SELECT amount, consumed_at
        FROM permissions_quota_ledger
        WHERE owner_id = ${ownerId}
          AND quota = ${quota}
          AND deleted_at IS NULL
      `),
    isLedgerUsageRows
  );
}

async function usedSince(
  db: AccessReader,
  args: {
    readonly ownerId: string;
    readonly quota: string;
    readonly startMs: number;
  }
): Promise<number> {
  const rows = await readQuotaLedgerRows(db, args.ownerId, args.quota);
  return unitsSince(
    rows.map((row) => ({
      amount: row['amount'],
      consumed_at: row['consumed_at'],
    })),
    args.startMs
  );
}

export async function evaluateQuota(
  db: AccessReader,
  args: {
    readonly identity: AccessIdentity;
    readonly quota: string;
    readonly nowMs: number;
    readonly clientAtMs: number;
    readonly amount: number;
  }
): Promise<Decision> {
  const access = await readAccess(db, args.identity, args.nowMs);
  const policy = policyAt(access.policy, args.clientAtMs);
  const subject = resolveSubject(policy, access.facts);
  const window = quotaWindowOf(policy, subject, args.quota, {
    nowMs: args.nowMs,
  });
  const used =
    window === undefined
      ? 0
      : await usedSince(db, {
          ownerId: args.identity.actorId,
          quota: args.quota,
          startMs: window.startMs,
        });
  return decideQuota(policy, subject, args.quota, {
    used,
    nowMs: args.nowMs,
    amount: args.amount,
  });
}
