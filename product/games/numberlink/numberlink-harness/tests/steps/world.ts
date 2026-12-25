import type { NumberlinkHarness } from '@libs/numberlink-harness-ts/numberlink-system';
import { NUMBERLINK_TARGET } from '@libs/numberlink-harness-ts/numberlink-system';
import {
  exampleSetup,
  scriptLifecycle,
} from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { setWorld, stepsFor } from '@pkgs/gherkin-shared-ts/registry';

type NumberlinkWorld = { readonly s: SystemScript<NumberlinkHarness> };
export const { Given, When, Then } = stepsFor<NumberlinkWorld>();

export function useNumberlinkWorld(target = NUMBERLINK_TARGET): void {
  setWorld(
    scriptLifecycle(async ({ testId }) => ({
      s: await target.open(exampleSetup(testId)),
    }))
  );
}
