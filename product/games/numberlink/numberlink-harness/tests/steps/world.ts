import {
  exampleSetup,
  scriptLifecycle,
} from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import { setWorld, stepsFor } from '@platform/gherkin-shared/registry';
import type { NumberlinkHarness } from '@product/numberlink-harness/numberlink-system';
import { NUMBERLINK_TARGET } from '@product/numberlink-harness/numberlink-system';

type NumberlinkWorld = { readonly s: SystemScript<NumberlinkHarness> };
export const { Given, When, Then } = stepsFor<NumberlinkWorld>();

export function useNumberlinkWorld(target = NUMBERLINK_TARGET): void {
  setWorld(
    scriptLifecycle(async ({ testId }) => ({
      s: await target.open(exampleSetup(testId)),
    }))
  );
}
