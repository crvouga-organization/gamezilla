import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { openBilling } from '@product/billing-harness/billing-actions';
import { subscriptionEntitlement } from '@product/billing-harness/billing-reads';
import { payAtCheckoutUnconfirmed } from '@product/billing-harness/checkout-actions';
import { paymentConfirmationsHeld } from '@product/billing-harness/provider-scenarios';
import { letTimePass } from '@product/test-world-harness/actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { openHarness } from './open-billing-harness';

const EIGHT_DAYS_MS = 8 * 24 * 60 * 60 * 1000;

test(
  'a payment the provider has not confirmed gives no subscription entitlement eight days later',
  async () => {
    // regression: billing-unconfirmed-payment-confirmed-by-return-lookup
    await using s = await openHarness();
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(openBilling, 'alice');
    await s.apply(payAtCheckoutUnconfirmed, 'alice');
    expect(await s.read(paymentConfirmationsHeld)).toBe(true);
    await s.apply(letTimePass, EIGHT_DAYS_MS);
    await s.apply(openBilling, 'alice');
    expect(await s.read(subscriptionEntitlement, 'alice')).toBe('none');
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
