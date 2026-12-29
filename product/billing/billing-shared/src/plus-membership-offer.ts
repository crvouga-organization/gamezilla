import type {
  OfferPriceSpec,
  SubscriptionOffer,
} from '@platform/payments-shared/offer';
import {
  MEMBERSHIP_NAME,
  PRODUCT_NAME,
} from '@product/product-identity-shared/product-identity';

export const PLUS_MEMBERSHIP_OFFER = {
  product: {
    catalogProductId: 'subscription',
    name: MEMBERSHIP_NAME,
    description: `Support ${PRODUCT_NAME}. Play is free without ads.`,
  },
  prices: {
    subscription_monthly: {
      key: 'subscription_monthly',
      catalogPriceId: 'subscription_monthly',
      unitAmount: 700,
      currency: 'usd',
      interval: 'month',
      trialPeriodDays: 7,
      version: '2026-12',
      taxBehavior: 'exclusive',
      migrationPolicy: 'keep_existing',
      currencyOptions: {
        inr: { unitAmount: 49900 },
        brl: { unitAmount: 2090 },
        ngn: { unitAmount: 660000 },
        zar: { unitAmount: 12900 },
        kes: { unitAmount: 95000 },
        eur: { unitAmount: 650 },
        gbp: { unitAmount: 570 },
        aud: { unitAmount: 1050 },
        cad: { unitAmount: 950 },
        mxn: { unitAmount: 11900 },
        jpy: { unitAmount: 1050 },
        sgd: { unitAmount: 930 },
        php: { unitAmount: 39000 },
      },
    },
    subscription_yearly: {
      key: 'subscription_yearly',
      catalogPriceId: 'subscription_yearly',
      unitAmount: 6000,
      currency: 'usd',
      interval: 'year',
      trialPeriodDays: 7,
      version: '2026-12',
      taxBehavior: 'exclusive',
      migrationPolicy: 'keep_existing',
      currencyOptions: {
        inr: { unitAmount: 429900 },
        brl: { unitAmount: 20900 },
        ngn: { unitAmount: 6600000 },
        zar: { unitAmount: 129000 },
        kes: { unitAmount: 950000 },
        eur: { unitAmount: 5590 },
        gbp: { unitAmount: 4890 },
        aud: { unitAmount: 8890 },
        cad: { unitAmount: 7990 },
        mxn: { unitAmount: 101900 },
        jpy: { unitAmount: 8990 },
        sgd: { unitAmount: 7990 },
        php: { unitAmount: 335000 },
      },
    },
  },
  defaultPriceKey: 'subscription_monthly',
  switchablePriceKeys: ['subscription_monthly', 'subscription_yearly'],
  portal: {
    defaultReturnUrlPath: '/more/billing',
    businessProfileHeadline: `${PRODUCT_NAME} ${MEMBERSHIP_NAME}`,
    cancellationReasons: ['too_expensive', 'missing_features', 'other'],
  },
  callbackPath: '/api/billing/callback',
  callbackDescription: `${PRODUCT_NAME} plus membership projection`,
} as const satisfies SubscriptionOffer & {
  readonly prices: Record<string, OfferPriceSpec>;
};
