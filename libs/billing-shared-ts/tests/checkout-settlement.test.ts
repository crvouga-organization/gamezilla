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

test('a retried checkout keeps its pending row when the retry starts in a later grace window', () => {
  const started = { ...checkout, operationId: 'operation-1' };
  const retried = {
    ...started,
    startedAtMs: CHECKOUT_SETTLEMENT_GRACE_MS + 1,
  };
  expect(pendingCheckoutId(retried, 'grace')).toBe(
    pendingCheckoutId(started, 'grace')
  );
  expect(pendingCheckoutId(started, 'final')).not.toBe(
    pendingCheckoutId(started, 'grace')
  );
  expect(
    pendingCheckoutId({ ...started, operationId: 'operation-2' }, 'grace')
  ).not.toBe(pendingCheckoutId(started, 'grace'));
  expect(
    checkoutSettlementDue.validatePayload({ ...checkout, operationId: ' ' })
  ).toBe(false);
  expect(checkoutSettlementDue.validatePayload(started)).toBe(true);
});
