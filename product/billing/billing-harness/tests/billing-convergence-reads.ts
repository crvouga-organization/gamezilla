import sql from '@platform/sql-shared/sql';
import {
  governingRow,
  rowGrantsSubscription,
} from '@product/billing-shared/governing-row';
import { providerSubscriptionsOf } from './billing-convergence-steps';
import { type BillingWorld, SUBSCRIBER_ACCOUNT } from './billing-world';

const GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export type SubscriptionRow = {
  readonly subscriptionId: string;
  readonly status: string;
  readonly priceKey: string | null;
  readonly periodEndMs: number | null;
  readonly endsAtPeriodEnd: boolean;
};

type StoredRow = {
  readonly provider_subscription_id: string;
  readonly status: string;
  readonly price_key: string | null;
  readonly current_period_end: string | null;
  readonly cancel_at_period_end: number | boolean | null;
};

export async function localSubscriptions(
  world: BillingWorld
): Promise<readonly SubscriptionRow[]> {
  const rows = await world.db.query(sql<StoredRow>`
    SELECT provider_subscription_id, status, price_key, current_period_end,
      cancel_at_period_end
    FROM billing_subscriptions
    WHERE account_id = ${SUBSCRIBER_ACCOUNT} AND deleted_at IS NULL
    ORDER BY provider_subscription_id`);
  return rows.map((row) => ({
    subscriptionId: row.provider_subscription_id,
    status: row.status,
    priceKey: row.price_key,
    periodEndMs:
      row.current_period_end === null
        ? null
        : Date.parse(row.current_period_end),
    endsAtPeriodEnd:
      row.cancel_at_period_end === true || row.cancel_at_period_end === 1,
  }));
}

async function providerSubscriptions(
  world: BillingWorld
): Promise<readonly SubscriptionRow[]> {
  const rows: SubscriptionRow[] = [];
  for (const subscription of await providerSubscriptionsOf(world)) {
    const change = await world.observer.readSubscription(subscription.id);
    if (change === null) continue;
    rows.push({
      subscriptionId: change.subscriptionId,
      status: change.subscription.status,
      priceKey: change.offerPriceKey,
      periodEndMs: change.subscription.periodEndMs,
      endsAtPeriodEnd: change.subscription.endsAtPeriodEnd,
    });
  }
  return rows.sort((a, b) => a.subscriptionId.localeCompare(b.subscriptionId));
}

const LIVE: ReadonlySet<string> = new Set(['trialing', 'active', 'delinquent']);

export async function divergences(
  world: BillingWorld
): Promise<readonly string[]> {
  const local = await localSubscriptions(world);
  const remote = await providerSubscriptions(world);
  const found: string[] = [];
  for (const row of local) {
    const truth = remote.find((r) => r.subscriptionId === row.subscriptionId);
    if (JSON.stringify(truth) !== JSON.stringify(row)) {
      found.push(
        `local ${JSON.stringify(row)} but provider ${JSON.stringify(truth ?? null)}`
      );
    }
  }
  for (const truth of remote) {
    if (!LIVE.has(truth.status)) continue;
    if (local.some((row) => row.subscriptionId === truth.subscriptionId))
      continue;
    found.push(`provider ${JSON.stringify(truth)} is unknown locally`);
  }
  return found;
}

export async function entitled(world: BillingWorld): Promise<boolean> {
  const rows = await world.db.query(sql<{
    readonly status: string;
    readonly current_period_end: string | null;
    readonly confirmed_at: string | null;
  }>`
    SELECT status, current_period_end, confirmed_at FROM billing_subscriptions
    WHERE account_id = ${SUBSCRIBER_ACCOUNT} AND deleted_at IS NULL`);
  return rowGrantsSubscription(governingRow(rows), {
    nowMs: world.session.ports.clock.now(),
    graceMs: GRACE_MS,
    confirmedAtMs: null,
  });
}

export type BillingEffects = {
  readonly subscriptions: readonly SubscriptionRow[];
  readonly customerLinks: number;
  readonly providerCustomers: number;
  readonly providerSubscriptions: number;
  readonly providerCharges: number;
};

export async function billingEffects(
  world: BillingWorld
): Promise<BillingEffects> {
  const links = await world.db.query(sql<{ readonly n: number }>`
    SELECT COUNT(*) AS n FROM auth_external_accounts
    WHERE user_id = ${SUBSCRIBER_ACCOUNT}`);
  const stripe = world.provider.stripe;
  return {
    subscriptions: await localSubscriptions(world),
    customerLinks: Number(links[0]?.n ?? 0),
    providerCustomers: (await stripe.customers.list({ limit: 100 })).data
      .length,
    providerSubscriptions: (await providerSubscriptionsOf(world)).length,
    providerCharges: (await stripe.charges.list({ limit: 100 })).data.length,
  };
}
