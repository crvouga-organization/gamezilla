import { expect, test } from 'bun:test';
import {
  CHECKOUT_OPEN_MS,
  CHECKOUT_SETTLEMENT_GRACE_MS,
  checkoutSettlementDue,
  pendingCheckoutId,
} from '@libs/billing-shared-ts/checkout-settlement';

const checkout = {
  provider: 'stripe',
  customerId: 'customer',
  accountId: 'owner',
  startedAtMs: 0,
};
test('checkout messages require a complete identity and a representable final deadline', () => {
  expect(checkoutSettlementDue.validatePayload(checkout)).toBe(true);
  for (const key of ['customerId', 'accountId', 'provider']) {
    for (const value of [undefined, null, '', ' ', ' customer', 4]) {
      expect(
        checkoutSettlementDue.validatePayload({ ...checkout, [key]: value })
      ).toBe(false);
    }
  }
  for (const startedAtMs of [
    -1,
    0.1,
    Number.NaN,
    Infinity,
    8_640_000_000_000_000 - CHECKOUT_OPEN_MS + 1,
  ]) {
    expect(
      checkoutSettlementDue.validatePayload({ ...checkout, startedAtMs })
    ).toBe(false);
  }
});

test('settlement retries deduplicate within one grace window and preserve final delivery', () => {
  const first = pendingCheckoutId(checkout, 'grace');
  expect(
    pendingCheckoutId(
      { ...checkout, startedAtMs: CHECKOUT_SETTLEMENT_GRACE_MS - 1 },
      'grace'
    )
  ).toBe(first);
  expect(
    pendingCheckoutId(
      { ...checkout, startedAtMs: CHECKOUT_SETTLEMENT_GRACE_MS },
      'grace'
    )
  ).not.toBe(first);
  expect(pendingCheckoutId(checkout, 'final')).not.toBe(first);
});
