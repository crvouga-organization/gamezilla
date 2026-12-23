import { propertyTarget } from '@pkgs/deterministic-scenario-shared-ts/property-target';
import type {
  InvariantSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import fc from 'fast-check';

export const DICE_SOURCE = 'libs/scenario-catalog-harness-ts';

const IN_RANGE: InvariantSpec = {
  id: 'dice.in-range',
  contract: 'A die shows one to six.',
  domain: 'gameplay',
  guarantee: 'safety',
  scope: 'one roll',
  timing: 'step',
  severity: 'high',
  evidence: 'the number shown',
  basis: `${DICE_SOURCE}/tests/dice-target.ts`,
  needs: [],
  trust: 'proven',
};

export function diceTarget(faces: number): ScenarioTarget {
  return propertyTarget<number>({
    id: 'test/dice',
    title: 'A die',
    domain: 'gameplay',
    sources: [DICE_SOURCE],
    mechanisms: ['property-based'],
    input: fc.integer({ min: 1, max: faces }),
    isInput: (value): value is number => typeof value === 'number',
    invariants: [
      {
        ...IN_RANGE,
        check: (shown) => {
          if (shown > 6) throw new Error(`the die shows ${String(shown)}`);
        },
      },
    ],
  });
}
