import type { ContentHarness } from '@product/game-puzzle-harness/content-system';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import {
  exampleSetup,
  scriptLifecycle,
} from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import { setWorld, stepsFor } from '@platform/gherkin-shared/registry';

type ContentWorld = { readonly s: SystemScript<ContentHarness> };
export const { Given, When, Then } = stepsFor<ContentWorld>();

export function useContentWorld(target = CONTENT_TARGET): void {
  setWorld(
    scriptLifecycle(async ({ testId }) => ({
      s: await target.open(exampleSetup(testId)),
    }))
  );
}
