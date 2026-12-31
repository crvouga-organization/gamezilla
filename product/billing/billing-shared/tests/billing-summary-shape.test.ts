import { expect, test } from 'bun:test';
import { BillingSummary } from '@product/billing-shared/billing-summary-query';
import { PREVIOUS_SUBSCRIPTION_KEY } from '@product/billing-shared/durable-billing-ids';

const subscription = {
  status: 'active',
  price_key: 'monthly',
  current_period_end: null,
  cancel_at_period_end: false,
  credit_cents: null,
  confirmed_at: null,
};

test('a summary saved under the earlier name still shows its subscription', () => {
  const read = BillingSummary.parse({
    [PREVIOUS_SUBSCRIPTION_KEY]: subscription,
    confirmedBy: 'provider',
  });
  expect(read.subscription).toEqual(subscription);
});

test('the current name wins when a summary carries both', () => {
  const read = BillingSummary.parse({
    [PREVIOUS_SUBSCRIPTION_KEY]: subscription,
    subscription: null,
    confirmedBy: 'provider',
  });
  expect(read.subscription).toBeNull();
});
