import type {
  AccessMoment,
  SubscriptionReading,
} from '@platform/payments-shared/precedence';
import {
  isSubscriptionLive,
  readSubscriptionStatus,
  governingSubscription as selectGoverningSubscription,
  subscriptionAccessLapsesAtMs,
  subscriptionGrantsAccess,
} from '@platform/payments-shared/precedence';
import type { SubscriptionStatus } from '@platform/payments-shared/subscription';

import type { Facts } from '@platform/policy-shared/facts';

export type SubscriptionSnapshot = {
  readonly status: SubscriptionStatus;
  readonly currentPeriodEndMs: number | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly verifiedAtMs: number | null;
};

export type SubscriptionRow = {
  readonly status: string | null;
  readonly current_period_end: string | null;
  readonly cancel_at_period_end: number | boolean | null;
  readonly confirmed_at: string | null;
};

function timestampMs(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function readSubscriptionSnapshot(
  row: SubscriptionRow | undefined
): SubscriptionSnapshot | null {
  if (row === undefined) return null;
  const status = readSubscriptionStatus(row.status);
  if (status === null) return null;
  return {
    status,
    currentPeriodEndMs: timestampMs(row.current_period_end),
    cancelAtPeriodEnd:
      row.cancel_at_period_end === true || row.cancel_at_period_end === 1,
    verifiedAtMs: timestampMs(row.confirmed_at),
  };
}

export function governingSubscription(
  rows: readonly SubscriptionRow[]
): SubscriptionSnapshot | null {
  const snapshots = rows.flatMap((row) => {
    const snapshot = readSubscriptionSnapshot(row);
    return snapshot === null ? [] : [snapshot];
  });
  return selectGoverningSubscription(snapshots, readingOf);
}

export type AccessInputs = {
  readonly signedIn: boolean;
  readonly accountId?: string | null;
  readonly subscription: SubscriptionSnapshot | null;
  readonly nowMs: number;
  readonly graceMs: number;
  readonly confirmedAtMs: number | null;
  readonly billingEnabled: boolean;
};

function readingOf(subscription: SubscriptionSnapshot): SubscriptionReading {
  return {
    status: subscription.status,
    periodEndMs: subscription.currentPeriodEndMs,
    verifiedAtMs: subscription.verifiedAtMs,
  };
}

function momentOf(inputs: AccessInputs): AccessMoment {
  return {
    nowMs: inputs.nowMs,
    graceMs: inputs.graceMs,
    confirmedAtMs: inputs.confirmedAtMs,
  };
}

export function resolveAccessFacts(inputs: AccessInputs): Facts {
  const subscription = inputs.signedIn ? inputs.subscription : null;
  const member =
    subscription !== null &&
    subscriptionGrantsAccess(readingOf(subscription), momentOf(inputs));
  const live = subscription !== null && isSubscriptionLive(subscription.status);
  return {
    auth: inputs.signedIn ? 'verified' : 'anonymous',
    ...(inputs.accountId === undefined
      ? {}
      : { accountId: inputs.signedIn ? inputs.accountId : null }),
    membership: member ? 'active' : 'none',
    subscription: live ? 'live' : 'none',
    billing: inputs.billingEnabled ? 'on' : 'off',
  };
}

export function accessFactsChangeAtMs(inputs: AccessInputs): number | null {
  const subscription = inputs.subscription;
  if (!inputs.signedIn || subscription === null) return null;
  return subscriptionAccessLapsesAtMs(
    readingOf(subscription),
    momentOf(inputs)
  );
}

export function accountAccessIdentity(accountId: string) {
  return { actorId: accountId, accountId, isAnon: false };
}

export const ACCESS_SOURCES = [
  'client_config',
  'billing_subscriptions',
  'permissions_rules',
] as const;
