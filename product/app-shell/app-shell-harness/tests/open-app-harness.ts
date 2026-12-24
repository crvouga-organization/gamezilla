import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness as openSystemHarness } from '@product/test-world-harness/open-harness';
import { APP_SYSTEM } from '@product/app-shell-harness/app-composition';

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(APP_SYSTEM, options);
}
