import {
  exampleSetup,
  scriptLifecycle,
} from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import {
  defineParameterType,
  setWorld,
  stepsFor,
} from '@platform/gherkin-shared/registry';
import { PARAMETER_TYPES } from '@product/test-world-harness/parameter-types';
import { WORD_TILES_TABLE_TARGET } from '@product/word-tiles-harness/word-tiles-system';
import type { WordTilesTable } from '@product/word-tiles-harness/word-tiles-table';

for (const spec of PARAMETER_TYPES) defineParameterType(spec);

type WordTilesWorld = { readonly s: SystemScript<WordTilesTable> };
export const { Given, When, Then } = stepsFor<WordTilesWorld>();

export function useWordTilesWorld(target = WORD_TILES_TABLE_TARGET): void {
  setWorld(
    scriptLifecycle(async ({ testId }) => ({
      s: await target.open(exampleSetup(testId)),
    }))
  );
}
