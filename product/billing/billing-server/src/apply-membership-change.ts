import { scheduleMembershipRecheck } from '@libs/billing-shared-ts/membership-recheck';
import type { SubscriptionChange } from '@pkgs/billing-root-shared-ts/subscription';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import { BILLING_LIFECYCLE_METRICS } from '@pkgs/observability-root-shared-ts/billing-metrics';
import { createMetric } from '@pkgs/observability-root-shared-ts/metric-contract';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

import { BillingSubscriptionRepository } from './billing-subscription-repository';
import { scheduleMembershipShown } from './membership-shown';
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
    change.membership.status === 'delinquent' &&
    previous?.status !== 'delinquent'
  ) {
    createMetric(BILLING_LIFECYCLE_METRICS.paymentFailed)(1, {});
  }
}

export async function projectMembershipChange(args: {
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
    status: change.membership.status,
    periodEndMs: change.membership.periodEndMs,
    endsAtPeriodEnd: change.membership.endsAtPeriodEnd,
    creditCents: change.creditCents ?? null,
    ...(change.disputedAtMs === undefined
      ? {}
      : { disputedAtMs: change.disputedAtMs }),
    readAtMs: args.readAtMs,
  });
  if (applied) {
    recordLifecycleMetrics(previous, change);
    await scheduleMembershipRecheck(args.tx, change, args.clock.now());
    if (!alreadyShown)
      await scheduleMembershipShown(args.tx, change, args.clock.now());
  }
  return applied;
}

export type Transact = <T>(work: (tx: SqlTx) => Promise<T>) => Promise<T>;

export function transactWith(sqlClient: SqlClient): Transact {
  return (work) => sqlClient.transaction(work);
}

export function transactWithin(tx: SqlTx): Transact {
  return (work) => work(tx);
}

export async function applyMembershipChange(args: {
  readonly sql: SqlClient;
  readonly clock: Clock;
  readonly accountId: string;
  readonly change: SubscriptionChange;
  readonly readAtMs: number;
}): Promise<boolean> {
  return args.sql.transaction((tx) => projectMembershipChange({ ...args, tx }));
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
    a.membership.status === b.membership.status &&
    a.membership.periodEndMs === b.membership.periodEndMs &&
    a.membership.endsAtPeriodEnd === b.membership.endsAtPeriodEnd &&
    sameNullable(a.creditCents, b.creditCents) &&
    sameNullable(a.disputedAtMs, b.disputedAtMs)
  );
}

const MAX_PROJECTIONS = 3;

export async function applyCurrentMembership(args: {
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
      (await args.transact((tx) =>
        projectMembershipChange({
          tx,
          clock: args.clock,
          accountId: args.accountId,
          change: written,
          readAtMs: writtenReadAtMs,
        })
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
