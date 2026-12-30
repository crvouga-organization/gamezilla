import type {
  AccessMoment,
  SubscriptionConfirmation,
  SubscriptionReading,
  SubscriptionStanding,
} from '@platform/payments-shared/precedence';
import {
  governingSubscription,
  readSubscriptionStatus,
  subscriptionConfirmation,
  subscriptionConfirmationChangesAtMs,
  subscriptionEntitlementEndsAtMs,
  subscriptionGrantsEntitlement,
} from '@platform/payments-shared/precedence';

export type RankColumns = {
  readonly status: string | null;
  readonly current_period_end: string | null;
};

export type StandingColumns = RankColumns & {
  readonly confirmed_at: string | null;
};

function timestampMs(value: string | null): number | null {
  if (value === null) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function standingOf(row: RankColumns): SubscriptionStanding {
  return {
    status: readSubscriptionStatus(row.status),
    periodEndMs: timestampMs(row.current_period_end),
  };
}

function readingOf(row: StandingColumns): SubscriptionReading {
  return {
    status: readSubscriptionStatus(row.status),
    periodEndMs: timestampMs(row.current_period_end),
    verifiedAtMs: timestampMs(row.confirmed_at),
  };
}

export function governingRow<T extends RankColumns>(
  rows: readonly T[]
): T | null {
  return governingSubscription(rows, standingOf);
}

export function rowGrantsEntitlement(
  row: StandingColumns | null,
  at: AccessMoment
): boolean {
  return row !== null && subscriptionGrantsEntitlement(readingOf(row), at);
}

export function rowEntitlementEndsAtMs(
  row: StandingColumns | null,
  at: AccessMoment
): number | null {
  return row === null
    ? null
    : subscriptionEntitlementEndsAtMs(readingOf(row), at);
}

export function rowSubscriptionConfirmation(
  row: StandingColumns | null,
  at: AccessMoment
): SubscriptionConfirmation {
  return row === null
    ? 'unknown'
    : subscriptionConfirmation(readingOf(row), at);
}

export function rowConfirmationChangesAtMs(
  row: StandingColumns | null,
  at: AccessMoment
): number | null {
  return row === null
    ? null
    : subscriptionConfirmationChangesAtMs(readingOf(row), at);
}
