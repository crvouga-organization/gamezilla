import type { SokobanHarness } from '@product/sokoban-harness/sokoban-system';
import { SOKOBAN_TARGET } from '@product/sokoban-harness/sokoban-system';
import {
  exampleSetup,
  scriptLifecycle,
} from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import { setWorld, stepsFor } from '@platform/gherkin-shared/registry';

type SokobanWorld = { readonly s: SystemScript<SokobanHarness> };
export const { Given, When, Then } = stepsFor<SokobanWorld>();

export function useSokobanWorld(target = SOKOBAN_TARGET): void {
  setWorld(
    scriptLifecycle(async ({ testId }) => ({
      s: await target.open(exampleSetup(testId)),
    }))
  );
}
