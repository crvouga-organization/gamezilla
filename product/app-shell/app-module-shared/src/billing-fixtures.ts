import { HARNESS_BILLING_HOST } from './harness-constants';

export const HARNESS_FIRST_BILLING_PROVIDER = 'stripe';

export function harnessBillingOrigin(provider: string): string {
  const prefix =
    provider === HARNESS_FIRST_BILLING_PROVIDER ? '' : `${provider}.`;
  return `http://${prefix}${HARNESS_BILLING_HOST}`;
}

export const HARNESS_BILLING_SECRET_KEY = 'sk_test_harness';

export const STACK_BILLING_TEST_KEY = 'sk_test_localhost_stack';

export const BILLING_FIXTURE_DAY_MS = 24 * 60 * 60 * 1000;
