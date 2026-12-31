import { expect, test } from 'bun:test';
import { chargesFor } from '@platform/payments-paddle-shared/paddle-subscription-fields';
import type { PaddleTransaction } from '@platform/payments-paddle-shared/wire';

const MONTHLY = 'subscription_monthly';
const WEEK = { interval: 'day', frequency: 7 } as const;

function openCheckout(price: {
  readonly catalogPriceId: string;
  readonly trial: boolean;
}): PaddleTransaction {
  return {
    id: 'txn_1',
    customer_id: 'ctm_alice',
    status: 'ready',
    checkout: null,
    items: [
      {
        price: {
          id: 'pri_1',
          product_id: 'pro_1',
          description: 'Sample offer',
          name: null,
          status: 'active',
          billing_cycle: { interval: 'month', frequency: 1 },
          unit_price: { amount: '700', currency_code: 'USD' },
          unit_price_overrides: [],
          custom_data: { catalog_price_id: price.catalogPriceId },
          trial_period: price.trial ? WEEK : null,
        },
      },
    ],
  };
}

test('an open checkout is used again only when it charges for the chosen price', () => {
  const pick = { catalogPriceId: MONTHLY, trialEligible: true };
  expect(
    chargesFor(openCheckout({ catalogPriceId: MONTHLY, trial: true }), pick)
  ).toBe(true);
  expect(
    chargesFor(openCheckout({ catalogPriceId: 'yearly', trial: true }), pick)
  ).toBe(false);
});

test('an open checkout with a free trial is not used again once the trial is spent', () => {
  const pick = { catalogPriceId: MONTHLY, trialEligible: false };
  expect(
    chargesFor(openCheckout({ catalogPriceId: MONTHLY, trial: true }), pick)
  ).toBe(false);
  expect(
    chargesFor(openCheckout({ catalogPriceId: MONTHLY, trial: false }), pick)
  ).toBe(true);
});
