import { describe, expect, test } from 'bun:test';
import {
  CHECKOUT_RETURN_PARAM,
  CHECKOUT_SESSION_PARAM,
  isPaidCheckoutReturn,
  stripePaidCheckoutReturnUrl,
} from '@pkgs/billing-root-shared-ts/checkout-return';

describe('checkout return URLs', () => {
  test('marks Stripe return URLs as paid and preserves existing query parameters', () => {
    const url = stripePaidCheckoutReturnUrl(
      'https://example.com/billing?tab=plan'
    );
    expect(url).toBe(
      `https://example.com/billing?tab=plan&${CHECKOUT_RETURN_PARAM}=paid&${CHECKOUT_SESSION_PARAM}={CHECKOUT_SESSION_ID}`
    );
  });

  test('recognizes only paid checkout return values', () => {
    expect(isPaidCheckoutReturn('paid')).toBe(true);
    expect(isPaidCheckoutReturn('cancelled')).toBe(false);
    expect(isPaidCheckoutReturn(undefined)).toBe(false);
  });
});
