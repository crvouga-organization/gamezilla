import type { SubscriptionStatus } from './subscription';

export type SubscriptionStanding = {
  readonly status: SubscriptionStatus | null;
  readonly periodEndMs: number | null;
};

const RANK: Readonly<Record<SubscriptionStatus, number>> = {
  active: 4,
  trialing: 3,
  delinquent: 2,
  incomplete: 1,
  ended: 0,
};

function rank(standing: SubscriptionStanding): number {
  return standing.status === null ? -1 : RANK[standing.status];
}

export function outranksSubscription(
  a: SubscriptionStanding,
  b: SubscriptionStanding
): boolean {
  const byRank = rank(a) - rank(b);
  if (byRank !== 0) return byRank > 0;
  return (
    (a.periodEndMs ?? Number.NEGATIVE_INFINITY) >
    (b.periodEndMs ?? Number.NEGATIVE_INFINITY)
  );
}

export function governingSubscription<T>(
  items: readonly T[],
  standingOf: (item: T) => SubscriptionStanding
): T | null {
  let best: T | null = null;
  let bestStanding: SubscriptionStanding | null = null;
  for (const item of items) {
    const standing = standingOf(item);
    if (bestStanding === null || outranksSubscription(standing, bestStanding)) {
      best = item;
      bestStanding = standing;
    }
  }
  return best;
}

export function isSubscriptionLive(status: SubscriptionStatus | null): boolean {
  return (
    status === 'active' || status === 'trialing' || status === 'delinquent'
  );
}

export function isSubscriptionListed(
  standing: SubscriptionStanding,
  endedSinceMs: number | null
): boolean {
  if (isSubscriptionLive(standing.status)) return true;
  return (
    endedSinceMs !== null &&
    standing.status === 'ended' &&
    standing.periodEndMs !== null &&
    standing.periodEndMs >= endedSinceMs
  );
}

export type SubscriptionReading = SubscriptionStanding & {
  readonly verifiedAtMs: number | null;
};

export type AccessMoment = {
  readonly nowMs: number;
  readonly graceMs: number;
  readonly confirmedAtMs: number | null;
};

export type SubscriptionConfirmation =
  | 'unknown'
  | 'confirmed'
  | 'stale'
  | 'unverified';

const DAY_MS = 24 * 60 * 60 * 1000;

const SUBSCRIPTION_CONFIRMATION_FRESH_MS = 2 * DAY_MS;

export function entitlementEndsAtMs(
  periodEndMs: number,
  graceMs: number
): number {
  return periodEndMs + graceMs;
}

function isRenewing(status: SubscriptionStatus | null): boolean {
  return status === 'active' || status === 'trialing';
}

function verifiedThroughMs(reading: SubscriptionReading): number | null {
  if (!isRenewing(reading.status) || reading.verifiedAtMs === null) return null;
  return Math.max(
    reading.verifiedAtMs,
    reading.periodEndMs ?? reading.verifiedAtMs
  );
}

export function subscriptionConfirmation(
  reading: SubscriptionReading,
  at: AccessMoment
): SubscriptionConfirmation {
  if (reading.status === null) return 'unknown';
  const through = verifiedThroughMs(reading);
  if (through === null) return 'confirmed';
  if (at.nowMs > through + at.graceMs) return 'unverified';
  return at.nowMs > through + SUBSCRIPTION_CONFIRMATION_FRESH_MS
    ? 'stale'
    : 'confirmed';
}

export function subscriptionConfirmationChangesAtMs(
  reading: SubscriptionReading,
  at: AccessMoment
): number | null {
  const through = verifiedThroughMs(reading);
  if (through === null) return null;
  const changes = [
    through + SUBSCRIPTION_CONFIRMATION_FRESH_MS + 1,
    through + at.graceMs + 1,
  ].filter((changeMs) => changeMs > at.nowMs);
  return changes.length === 0 ? null : Math.min(...changes);
}

function earliest(times: readonly (number | null)[]): number | null {
  const known = times.filter((time): time is number => time !== null);
  return known.length === 0 ? null : Math.min(...known);
}

function accessRunsOutAtMs(
  reading: SubscriptionReading,
  at: AccessMoment
): number | null {
  const unsyncedAfter =
    at.confirmedAtMs === null ? null : at.confirmedAtMs + at.graceMs;
  const through = verifiedThroughMs(reading);
  const unverifiedAfter = through === null ? null : through + at.graceMs;
  const periodAfter =
    isRenewing(reading.status) || reading.periodEndMs === null
      ? null
      : entitlementEndsAtMs(reading.periodEndMs, at.graceMs);
  return earliest([unsyncedAfter, unverifiedAfter, periodAfter]);
}

export function subscriptionGrantsEntitlement(
  reading: SubscriptionReading,
  at: AccessMoment
): boolean {
  if (reading.status === null || reading.status === 'incomplete') {
    return false;
  }
  if (!isRenewing(reading.status) && reading.periodEndMs === null) return false;
  const runsOut = accessRunsOutAtMs(reading, at);
  return runsOut === null || at.nowMs <= runsOut;
}

export function subscriptionEntitlementEndsAtMs(
  reading: SubscriptionReading,
  at: AccessMoment
): number | null {
  if (!subscriptionGrantsEntitlement(reading, at)) return null;
  const runsOut = accessRunsOutAtMs(reading, at);
  return runsOut === null ? null : runsOut + 1;
}

function isSubscriptionStatus(value: string): value is SubscriptionStatus {
  return Object.hasOwn(RANK, value);
}

export function readSubscriptionStatus(
  value: string | null | undefined
): SubscriptionStatus | null {
  return typeof value === 'string' && isSubscriptionStatus(value)
    ? value
    : null;
}
