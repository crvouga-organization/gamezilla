import type { SokobanHarness } from '@libs/sokoban-harness-ts/sokoban-system';
import { SOKOBAN_TARGET } from '@libs/sokoban-harness-ts/sokoban-system';
import {
  exampleSetup,
  scriptLifecycle,
} from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { setWorld, stepsFor } from '@pkgs/gherkin-shared-ts/registry';

type SokobanWorld = { readonly s: SystemScript<SokobanHarness> };
export const { Given, When, Then } = stepsFor<SokobanWorld>();

export function useSokobanWorld(target = SOKOBAN_TARGET): void {
  setWorld(
    scriptLifecycle(async ({ testId }) => ({
      s: await target.open(exampleSetup(testId)),
    }))
  );
}
