import { ACCOUNT_PRIVACY_HARNESS_SLICE } from '@product/account-privacy-harness/account-privacy-harness-slice';
import { BILLING_HARNESS_SLICE } from '@product/billing-harness/billing-harness-slice';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness as openSystemHarness } from '@product/test-world-harness/open-harness';
import { composeHarnessSlices } from '@product/test-world-harness/slices';

export const BILLING_SYSTEM = defineProductSystem(
  composeHarnessSlices('billing', [
    ACCOUNT_PRIVACY_HARNESS_SLICE,
    BILLING_HARNESS_SLICE,
  ])
);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(BILLING_SYSTEM, options);
}
