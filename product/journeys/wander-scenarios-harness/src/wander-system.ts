import type { SystemCore } from '@platform/test-runtime-shared/registry';
import {
  attachSystemRegistry,
  getSystemRegistry,
} from '@platform/test-runtime-shared/registry';
import { JOURNEY_SYSTEM } from '@product/journey-scenarios-harness/journey-system';
import type { ProductHarness } from '@product/test-world-harness/harness';

const JUDGES_A_COMMAND_NOBODY_GIVES_HERE = 'nextPuzzleDifferent';

export const WANDER_SYSTEM: SystemCore<ProductHarness, unknown> = {
  ...JOURNEY_SYSTEM,
};

const registry = getSystemRegistry(JOURNEY_SYSTEM);
attachSystemRegistry(WANDER_SYSTEM, {
  ...registry,
  properties: registry.properties.filter(
    ({ name }) => name !== JUDGES_A_COMMAND_NOBODY_GIVES_HERE
  ),
});
