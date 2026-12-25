import type { SubscriptionOffer } from './offer';
import type { Subscription, SubscriptionStatus } from './subscription';

export const CONTRACT_NOW_MS = 1_800_000_000_000;

const DAY_MS = 24 * 60 * 60 * 1000;

export const CONTRACT_PERIOD_END_MS = CONTRACT_NOW_MS + 7 * DAY_MS;

export const CONTRACT_ENDED_AT_MS = CONTRACT_NOW_MS - DAY_MS;

export type ContractSituation =
  | 'trialing'
  | 'active'
  | 'canceling'
  | 'renewal_failed'
  | 'retries_exhausted'
  | 'ended_at_period_end'
  | 'canceled_immediately'
  | 'first_payment_incomplete'
  | 'first_payment_expired'
  | 'paused';

export const CONTRACT_SITUATIONS: readonly ContractSituation[] = [
  'trialing',
  'active',
  'canceling',
  'renewal_failed',
  'retries_exhausted',
  'ended_at_period_end',
  'canceled_immediately',
  'first_payment_incomplete',
  'first_payment_expired',
  'paused',
];

function subscription(
  status: SubscriptionStatus,
  periodEndMs: number,
  endsAtPeriodEnd = false
): Subscription {
  return { status, periodEndMs, endsAtPeriodEnd };
}

export const CONTRACT_EXPECTED: Readonly<
  Record<ContractSituation, Subscription>
> = {
  trialing: subscription('trialing', CONTRACT_PERIOD_END_MS),
  active: subscription('active', CONTRACT_PERIOD_END_MS),
  canceling: subscription('active', CONTRACT_PERIOD_END_MS, true),
  renewal_failed: subscription('delinquent', CONTRACT_PERIOD_END_MS),
  retries_exhausted: subscription('ended', CONTRACT_PERIOD_END_MS),
  ended_at_period_end: subscription('ended', CONTRACT_PERIOD_END_MS),
  canceled_immediately: subscription('ended', CONTRACT_ENDED_AT_MS),
  first_payment_incomplete: subscription('incomplete', CONTRACT_PERIOD_END_MS),
  first_payment_expired: subscription('ended', CONTRACT_PERIOD_END_MS),
  paused: subscription('ended', CONTRACT_PERIOD_END_MS),
};

export const CONTRACT_OFFER: SubscriptionOffer = {
  product: {
    catalogProductId: 'subscription',
    name: 'Unlimited',
    description: 'Contract product',
  },
  prices: {
    subscription_monthly: {
      key: 'subscription_monthly',
      catalogPriceId: 'subscription_monthly',
      unitAmount: 700,
      currency: 'usd',
      interval: 'month',
      trialPeriodDays: 7,
      currencyOptions: {},
    },
    subscription_yearly: {
      key: 'subscription_yearly',
      catalogPriceId: 'subscription_yearly',
      unitAmount: 6000,
      currency: 'usd',
      interval: 'year',
      trialPeriodDays: 7,
      currencyOptions: {},
    },
  },
  defaultPriceKey: 'subscription_monthly',
  switchablePriceKeys: ['subscription_monthly', 'subscription_yearly'],
  portal: {
    defaultReturnUrlPath: '/more/billing',
    businessProfileHeadline: 'Contract Unlimited',
    cancellationReasons: ['too_expensive', 'other'],
  },
  callbackPath: '/api/billing/callback',
  callbackDescription: 'Contract subscription callbacks',
};
