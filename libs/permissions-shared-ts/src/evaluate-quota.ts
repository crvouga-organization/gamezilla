import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import {
  decideQuota,
  quotaWindowOf,
} from '@pkgs/permissions-shared-ts/decision';
import { policyAt } from '@pkgs/permissions-shared-ts/policy';
import { resolveSubject } from '@pkgs/permissions-shared-ts/resolve';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { unitsSince } from './ledger-time';
import type { AccessIdentity, AccessReader } from './read-access';
import { readAccess } from './read-access';

export type QuotaLedgerRow = {
  readonly idempotency_key: unknown;
  readonly amount: unknown;
  readonly consumed_at: unknown;
};

export async function readQuotaLedgerRows(
  db: AccessReader,
  args: {
    readonly ownerId: string;
    readonly quota: string;
  }
): Promise<readonly QuotaLedgerRow[]> {
  const rows = await db.query(sql<Record<string, unknown>>`
    SELECT idempotency_key, amount, consumed_at
    FROM permissions_quota_ledger
    WHERE owner_id = ${args.ownerId}
      AND quota = ${args.quota}
      AND deleted_at IS NULL
  `);
  return rows.map((row) => ({
    idempotency_key: row['idempotency_key'],
    amount: row['amount'],
    consumed_at: row['consumed_at'],
  }));
}

export async function evaluateQuotaWithLedger(
  db: AccessReader,
  args: {
    readonly identity: AccessIdentity;
    readonly quota: string;
    readonly nowMs: number;
    readonly clientAtMs: number;
    readonly amount: number;
  }
): Promise<{
  readonly decision: Decision;
  readonly ledger: readonly QuotaLedgerRow[];
}> {
  const [access, ledger] = await Promise.all([
    readAccess(db, args.identity, args.nowMs),
    readQuotaLedgerRows(db, {
      ownerId: args.identity.actorId,
      quota: args.quota,
    }),
  ]);
  const policy = policyAt(access.policy, args.clientAtMs);
  const subject = resolveSubject(policy, access.facts);
  const window = quotaWindowOf(policy, subject, args.quota, {
    nowMs: args.nowMs,
  });
  const used = window === undefined ? 0 : unitsSince(ledger, window.startMs);
  return {
    decision: decideQuota(policy, subject, args.quota, {
      used,
      nowMs: args.nowMs,
      amount: args.amount,
    }),
    ledger,
  };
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
  return (await evaluateQuotaWithLedger(db, args)).decision;
}
