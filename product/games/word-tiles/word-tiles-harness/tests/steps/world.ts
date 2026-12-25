import { PARAMETER_TYPES } from '@libs/harness-ts/parameter-types';
import { WORD_TILES_TABLE_TARGET } from '@libs/word-tiles-harness-ts/word-tiles-system';
import type { WordTilesTable } from '@libs/word-tiles-harness-ts/word-tiles-table';
import {
  exampleSetup,
  scriptLifecycle,
} from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import {
  defineParameterType,
  setWorld,
  stepsFor,
} from '@pkgs/gherkin-shared-ts/registry';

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
