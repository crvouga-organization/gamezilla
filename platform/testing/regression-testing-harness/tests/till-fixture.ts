import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

type Till = { coins: number; open: boolean };

export type TillBehaviour =
  | 'sound'
  | 'overdraws'
  | 'explodes'
  | 'always-shut'
  | 'has-no-drawer';

const LIMIT = 3;

export const OVERDRAWN: Scenario = {
  target: 'test/till',
  fidelity: 'in-process',
  seed: 1,
  input: null,
  network: null,
  steps: [
    { action: 'put', args: [1] },
    { action: 'take', args: [2] },
  ],
  decisions: null,
};

function tillSystem(behaviour: TillBehaviour) {
  const put = defineAction<Till, [number]>({
    name: 'put',
    enabled: ({ open }) => open,
    act: (till, coins) => {
      if (behaviour === 'explodes') throw new RangeError('the till is on fire');
      till.coins += coins;
    },
  });
  const take = defineAction<Till, [number]>({
    name: 'take',
    enabled: ({ open }) => open,
    act: (till, coins) => {
      if (behaviour === 'overdraws' || till.coins >= coins) till.coins -= coins;
    },
  });
  return defineSystem<Till>({
    name: 'till',
    create: () => ({ coins: 0, open: behaviour !== 'always-shut' }),
    observe: ({ coins }) => ({ coins: Math.min(coins, LIMIT) }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: behaviour === 'has-no-drawer' ? [put] : [put, take],
  });
}

export function tillTarget(behaviour: TillBehaviour): ScenarioTarget {
  return systemTarget<Till>({
    id: 'test/till',
    title: 'A till',
    domain: 'gameplay',
    sources: ['platform/testing/regression-testing-harness/tests'],
    mechanisms: ['model-based'],
    simulation: 'Nothing outside this fixture exists.',
    system: tillSystem(behaviour),
    invariants: [
      {
        id: 'till.never-negative',
        contract: 'A till never owes money.',
        domain: 'gameplay',
        guarantee: 'safety',
        scope: 'one till',
        timing: 'step',
        severity: 'high',
        evidence: 'the coins in the till',
        basis: 'the fixture itself',
        needs: [],
        trust: 'proven',
        check: ({ surface: { coins } }) => {
          if (coins < 0) throw new Error(`the till owes ${String(-coins)}`);
        },
      },
    ],
    maxSteps: 5,
  });
}
