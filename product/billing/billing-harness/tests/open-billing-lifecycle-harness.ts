import { BILLING_HARNESS_SLICE } from '@product/billing-harness/billing-harness-slice';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness as openSystemHarness } from '@product/test-world-harness/open-harness';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { BILLING_LIFECYCLE_PROPERTIES } from './billing-lifecycle-properties';
import { billingStimulus } from './billing-lifecycle-stimuli';

const BILLING_LIFECYCLE_SYSTEM = defineProductSystem(
  composeHarnessSlices('billing', [
    {
      ...BILLING_HARNESS_SLICE,
      properties: [
        ...(BILLING_HARNESS_SLICE.properties ?? []),
        ...BILLING_LIFECYCLE_PROPERTIES,
      ],
      actions: [...(BILLING_HARNESS_SLICE.actions ?? []), billingStimulus],
    },
  ])
);

export function openLifecycleHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(BILLING_LIFECYCLE_SYSTEM, options);
}
