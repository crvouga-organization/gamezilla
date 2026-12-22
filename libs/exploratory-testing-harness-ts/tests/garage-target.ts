import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';

type Garage = { cars: number };

const CAPACITY = 3;

function garageSystem(overfills: boolean) {
  return defineSystem<Garage>({
    name: 'garage',
    create: () => ({ cars: 0 }),
    observe: ({ cars }) => ({ cars }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [
      defineAction<Garage>({
        name: 'enter',
        enabled: ({ cars }) => overfills || cars < CAPACITY,
        act: (garage) => {
          garage.cars += 1;
        },
      }),
      defineAction<Garage>({
        name: 'leave',
        enabled: ({ cars }) => cars > 0,
        act: (garage) => {
          garage.cars -= 1;
        },
      }),
    ],
  });
}

export const SOUND_GARAGE = garage(false);
export const OVERFILLED_GARAGE = garage(true);

function garage(overfills: boolean): ScenarioTarget {
  return systemTarget<Garage>({
    id: 'test/garage',
    title: 'A garage',
    domain: 'gameplay',
    sources: ['libs/exploratory-testing-harness-ts'],
    mechanisms: ['model-based'],
    simulation: 'Nothing outside this fixture exists.',
    system: garageSystem(overfills),
    invariants: [
      {
        id: 'garage.within-capacity',
        contract: 'A garage never holds more cars than it has places.',
        domain: 'gameplay',
        guarantee: 'safety',
        scope: 'one garage',
        timing: 'step',
        severity: 'high',
        evidence: 'the cars inside',
        basis: 'the fixture itself',
        needs: [],
        trust: 'proven',
        check: ({ surface: { cars } }) => {
          if (cars > CAPACITY) throw new Error(`${String(cars)} cars inside`);
        },
      },
    ],
    maxSteps: 8,
  });
}
