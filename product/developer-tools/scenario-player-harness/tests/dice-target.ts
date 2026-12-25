import { propertyTarget } from '@pkgs/deterministic-scenario-shared-ts/property-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import fc from 'fast-check';

export const dice = (isOff: (shown: number) => boolean): ScenarioTarget =>
  propertyTarget<number>({
    id: 'test/dice',
    title: 'A die that sometimes shows more than six',
    domain: 'gameplay',
    sources: ['libs/scenario-player-harness-ts'],
    mechanisms: ['property-based'],
    input: fc.integer({ min: 1, max: 8 }),
    isInput: (value): value is number => typeof value === 'number',
    invariants: [
      {
        id: 'dice.in-range',
        contract: 'A die shows one to six.',
        domain: 'gameplay',
        guarantee: 'safety',
        scope: 'one roll',
        timing: 'step',
        severity: 'high',
        evidence: 'the number shown',
        basis: 'libs/scenario-player-harness-ts/tests/dice-target.ts',
        needs: [],
        trust: 'proven',
        check: (shown) => {
          if (isOff(shown)) throw new Error(`the die shows ${String(shown)}`);
        },
      },
    ],
  });

export const LOADED_DICE = dice((shown) => shown > 6);
