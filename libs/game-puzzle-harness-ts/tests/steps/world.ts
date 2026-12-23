import type { ContentHarness } from '@libs/game-puzzle-harness-ts/content-system';
import { CONTENT_TARGET } from '@libs/game-puzzle-harness-ts/content-system';
import {
  exampleSetup,
  scriptLifecycle,
} from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { setWorld, stepsFor } from '@pkgs/gherkin-shared-ts/registry';

type ContentWorld = { readonly s: SystemScript<ContentHarness> };
export const { Given, When, Then } = stepsFor<ContentWorld>();

export function useContentWorld(target = CONTENT_TARGET): void {
  setWorld(
    scriptLifecycle(async ({ testId }) => ({
      s: await target.open(exampleSetup(testId)),
    }))
  );
}
