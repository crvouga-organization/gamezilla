import type { OpenHarnessOptions } from '@product/app-harness/mode';
import type { OpenHarness } from '@product/app-harness/open-harness';
import { openHarness as openSystemHarness } from '@product/app-harness/open-harness';
import { APP_SYSTEM } from '@product/runtime-harness/app-composition';

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(APP_SYSTEM, options);
}
