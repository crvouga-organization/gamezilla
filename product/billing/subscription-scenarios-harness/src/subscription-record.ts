import sql from '@platform/sql-shared/sql';
import { mySubscription } from '@product/billing-shared/my-subscription-query';
import type { ProviderRecord, ProviderSubscription } from './provider-record';
import { placeOf } from './provider-record';
import type { SubscriptionDatabase } from './subscription-server';
import { deviceOf, readerOf } from './subscription-server';

const DAY_MS = 24 * 60 * 60 * 1000;

export const GRACE_MS = 7 * DAY_MS;

export type KeptSubscription = {
  readonly provider: string;
  readonly id: string;
  readonly account: string;
  readonly standing: string;
  readonly priceKey: string | null;
  readonly periodEndMs: number | null;
  readonly endsAtPeriodEnd: boolean;
  readonly credit: number;
};

export type KeptPayment = {
  readonly provider: string;
  readonly id: string;
  readonly account: string;
  readonly amount: number;
  readonly refunded: number;
};

export type CustomerLink = {
  readonly provider: string;
  readonly customer: string;
  readonly account: string;
};

export type Look = {
  readonly atMs: number;
  readonly truth: ProviderRecord;
  readonly kept: readonly KeptSubscription[];
  readonly payments: readonly KeptPayment[];
  readonly links: readonly CustomerLink[];
  readonly granted: ReadonlySet<string>;
};

function momentMs(value: unknown): number | null {
  return typeof value === 'string' ? Date.parse(value) : null;
}

export async function readKept(
  db: SubscriptionDatabase,
  account: string,
  nowMs: number
): Promise<readonly KeptSubscription[]> {
  const tables = await mySubscription.run(
    {
      db: readerOf(db),
      env: { ...deviceOf(account), now: () => new Date(nowMs) },
    },
    {}
  );
  return Object.values(tables)
    .flat()
    .filter((row) => row['deleted_at'] === null)
    .map((row) => ({
      provider: String(row['provider']),
      id: String(row['provider_subscription_id']),
      account: String(row['account_id']),
      standing: String(row['status']),
      priceKey: typeof row['price_key'] === 'string' ? row['price_key'] : null,
      periodEndMs: momentMs(row['current_period_end']),
      endsAtPeriodEnd: Number(row['cancel_at_period_end'] ?? 0) === 1,
      credit: Number(row['credit_cents'] ?? 0),
    }));
}

export async function readPayments(
  db: SubscriptionDatabase
): Promise<readonly KeptPayment[]> {
  const rows = await db.query(sql<{
    readonly provider: string;
    readonly payment_id: string;
    readonly account_id: string;
    readonly amount_minor: number | string;
    readonly refunded_minor: number | string;
  }>`SELECT provider, payment_id, account_id, amount_minor, refunded_minor
    FROM billing_payment_evidence WHERE deleted_at IS NULL ORDER BY id`);
  return rows.map((row) => ({
    provider: row.provider,
    id: row.payment_id,
    account: row.account_id,
    amount: Number(row.amount_minor),
    refunded: Number(row.refunded_minor),
  }));
}

export async function readLinks(
  db: SubscriptionDatabase
): Promise<readonly CustomerLink[]> {
  const rows = await db.query(sql<{
    readonly provider: string;
    readonly external_id: string;
    readonly user_id: string;
  }>`SELECT provider, external_id, user_id FROM auth_external_accounts
    WHERE provider LIKE 'billing:%' ORDER BY id`);
  return rows.map((row) => ({
    provider: row.provider.slice('billing:'.length),
    customer: row.external_id,
    account: row.user_id,
  }));
}

export function paidUntilMs(
  subscription: ProviderSubscription,
  refunded: ReadonlySet<string>
): number | null {
  const { standing, periodEndMs, endedAtMs } = subscription;
  if (standing === 'incomplete') return null;
  if (standing !== 'ended') return periodEndMs;
  if (refunded.has(placeOf(subscription))) return null;
  return endedAtMs === null ? periodEndMs : Math.min(periodEndMs, endedAtMs);
}

export function hasSubscriptionEntitlement(
  subscription: ProviderSubscription,
  at: { readonly atMs: number; readonly refunded: ReadonlySet<string> }
): boolean {
  const { standing } = subscription;
  if (standing === 'trialing' || standing === 'active') return true;
  const until = paidUntilMs(subscription, at.refunded);
  return until !== null && at.atMs <= until + GRACE_MS;
}
