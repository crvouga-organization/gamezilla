import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

type Garage = { cars: number };

type Trouble = 'overfills' | 'forgets-an-error';

const CAPACITY = 3;

function garageSystem(trouble: Trouble | null) {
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
        enabled: ({ cars }) => trouble === 'overfills' || cars < CAPACITY,
        act: (garage) => {
          garage.cars += 1;
          if (trouble === 'forgets-an-error' && garage.cars === CAPACITY)
            void Promise.reject(new Error('the full sign is broken'));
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

export const SOUND_GARAGE = garage(null);
export const OVERFILLED_GARAGE = garage('overfills');
export const FORGETFUL_GARAGE = garage('forgets-an-error');

function garage(trouble: Trouble | null): ScenarioTarget {
  return systemTarget<Garage>({
    id: 'test/garage',
    title: 'A garage',
    domain: 'gameplay',
    sources: ['product/developer-tools/exploratory-testing-harness'],
    mechanisms: ['model-based'],
    simulation: 'Nothing outside this fixture exists.',
    system: garageSystem(trouble),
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
