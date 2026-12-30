import type { Clock } from '@platform/clock-shared/types';
import { BILLING_LIFECYCLE_METRICS } from '@platform/observability-shared/billing-metrics';
import { createMetric } from '@platform/observability-shared/metric-contract';
import type { SubscriptionChange } from '@platform/payments-shared/subscription';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { scheduleSubscriptionRecheck } from '@product/billing-shared/subscription-recheck';
import {
  NO_CHANGE,
  subscriptionChange,
  type Transact,
  transactWith,
} from './billing-changes';
import { BillingSubscriptionRepository } from './billing-subscription-repository';
import { scheduleSubscriptionShown } from './subscription-shown';
import { isAlreadyShown } from './webhook-timeliness';

type PreviousSubscriptionState = {
  readonly status: string | null;
  readonly disputed_at: string | Date | null;
};

async function readPreviousSubscriptionState(
  tx: SqlTx,
  change: SubscriptionChange
): Promise<PreviousSubscriptionState | undefined> {
  const [row] = await tx.query(sql<PreviousSubscriptionState>`
    SELECT status, disputed_at
    FROM billing_subscriptions
    WHERE id = ${`${change.provider}:${change.subscriptionId}`}
      AND deleted_at IS NULL
    LIMIT 1
  `);
  return row;
}

function recordLifecycleMetrics(
  previous: PreviousSubscriptionState | undefined,
  change: SubscriptionChange
): void {
  const previousDisputedMs =
    previous?.disputed_at == null
      ? null
      : new Date(previous.disputed_at).getTime();
  if (
    change.disputedAtMs != null &&
    change.disputedAtMs !== previousDisputedMs
  ) {
    createMetric(BILLING_LIFECYCLE_METRICS.disputes)(1, {});
  }
  if (
    change.subscription.status === 'delinquent' &&
    previous?.status !== 'delinquent'
  ) {
    createMetric(BILLING_LIFECYCLE_METRICS.paymentFailed)(1, {});
  }
}

export async function projectSubscriptionChange(args: {
  readonly tx: SqlTx;
  readonly clock: Clock;
  readonly accountId: string;
  readonly change: SubscriptionChange;
  readonly readAtMs: number;
}): Promise<boolean> {
  const { change } = args;
  const alreadyShown = await isAlreadyShown(args.tx, change);
  const previous = await readPreviousSubscriptionState(args.tx, change);
  const applied = await new BillingSubscriptionRepository(
    args.tx,
    args.clock
  ).upsert({
    provider: change.provider,
    accountId: args.accountId,
    subscriptionId: change.subscriptionId,
    offerPriceKey: change.offerPriceKey,
    currency: change.currency ?? null,
    unitAmountMinor: change.unitAmountMinor ?? null,
    priceVersion: change.priceVersion ?? null,
    providerPriceId: change.providerPriceId ?? null,
    status: change.subscription.status,
    periodEndMs: change.subscription.periodEndMs,
    endsAtPeriodEnd: change.subscription.endsAtPeriodEnd,
    creditCents: change.creditCents ?? null,
    ...(change.disputedAtMs === undefined
      ? {}
      : { disputedAtMs: change.disputedAtMs }),
    readAtMs: args.readAtMs,
  });
  if (applied) {
    recordLifecycleMetrics(previous, change);
    await scheduleSubscriptionRecheck(args.tx, change, args.clock.now());
    if (!alreadyShown)
      await scheduleSubscriptionShown(args.tx, change, args.clock.now());
  }
  return applied;
}

export async function applySubscriptionChange(args: {
  readonly sql: SqlClient;
  readonly clock: Clock;
  readonly accountId: string;
  readonly change: SubscriptionChange;
  readonly readAtMs: number;
}): Promise<boolean> {
  return transactWith(args.sql, () => args.clock.now())(
    (tx) => projectSubscriptionChange({ ...args, tx }),
    (applied) => (applied ? subscriptionChange(args.accountId) : NO_CHANGE)
  );
}

function sameNullable<T>(
  a: T | null | undefined,
  b: T | null | undefined
): boolean {
  return (a ?? null) === (b ?? null);
}

function samePriceFields(
  a: SubscriptionChange,
  b: SubscriptionChange
): boolean {
  return (
    a.offerPriceKey === b.offerPriceKey &&
    sameNullable(a.currency, b.currency) &&
    sameNullable(a.unitAmountMinor, b.unitAmountMinor) &&
    sameNullable(a.priceVersion, b.priceVersion) &&
    sameNullable(a.providerPriceId, b.providerPriceId)
  );
}

function sameReading(a: SubscriptionChange, b: SubscriptionChange): boolean {
  return (
    a.subscriptionId === b.subscriptionId &&
    samePriceFields(a, b) &&
    a.subscription.status === b.subscription.status &&
    a.subscription.periodEndMs === b.subscription.periodEndMs &&
    a.subscription.endsAtPeriodEnd === b.subscription.endsAtPeriodEnd &&
    sameNullable(a.creditCents, b.creditCents) &&
    sameNullable(a.disputedAtMs, b.disputedAtMs)
  );
}

const MAX_PROJECTIONS = 3;

export async function applyCurrentSubscription(args: {
  readonly transact: Transact;
  readonly clock: Clock;
  readonly accountId: string;
  readonly change: SubscriptionChange;
  readonly readAtMs: number;
  readonly read: () => Promise<SubscriptionChange | null>;
}): Promise<boolean> {
  let change = args.change;
  let readAtMs = args.readAtMs;
  let applied = false;
  for (let attempt = 0; attempt < MAX_PROJECTIONS; attempt++) {
    const written = change;
    const writtenReadAtMs = readAtMs;
    applied =
      (await args.transact(
        (tx) =>
          projectSubscriptionChange({
            tx,
            clock: args.clock,
            accountId: args.accountId,
            change: written,
            readAtMs: writtenReadAtMs,
          }),
        (projected) =>
          projected ? subscriptionChange(args.accountId) : NO_CHANGE
      )) || applied;
    readAtMs = args.clock.now();
    const current = await args.read();
    if (
      current === null ||
      current.provider !== written.provider ||
      current.customerId !== written.customerId ||
      sameReading(current, written)
    )
      return applied;
    change = current;
  }
  return applied;
}
