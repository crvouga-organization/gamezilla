import { propertyTarget } from '@platform/deterministic-scenario-shared/property-target';
import type {
  InvariantSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import fc from 'fast-check';

export const DICE_SOURCE = 'product/developer-tools/scenario-catalog-harness';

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
  const target = propertyTarget<number>({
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
  return {
    ...target,
    invariants: target.invariants.filter(({ id }) => id === IN_RANGE.id),
  };
}
