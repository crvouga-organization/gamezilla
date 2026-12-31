import { expect, test } from 'bun:test';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import { createFaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { exploreWithinBounds } from '../src/bounded-exploration';
import type { ExplorationStrategy } from '../src/strategies';

type Shop = {
  readonly faults: FaultRecorder;
  isArmed: boolean;
  saves: number;
};

const FAULT = 'nextSaveIsRefused';
const PASTIMES = [
  'looks',
  'waits',
  'turns',
  'reads',
  'walks',
  'talks',
  'rests',
  'hums',
] as const;

const saves = defineAction<Shop>({
  name: 'saves',
  act: (shop) => {
    shop.faults.visit(FAULT, [], shop.isArmed);
    if (!shop.isArmed) shop.saves += 1;
    shop.isArmed = false;
  },
});

const nextSaveIsRefused = defineAction<Shop>({
  name: FAULT,
  act: (shop) => {
    shop.isArmed = true;
  },
});

const shop = systemTarget<Shop>({
  id: 'test/shop',
  title: 'A shop in which the next save can be refused',
  domain: 'persistence',
  sources: ['platform/testing/exploratory-testing-shared/tests'],
  mechanisms: ['fault-injection'],
  simulation: 'Nothing outside this fixture exists.',
  system: defineSystem<Shop>({
    name: 'shop',
    create: () => ({
      faults: createFaultRecorder(),
      isArmed: false,
      saves: 0,
    }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [
      saves,
      nextSaveIsRefused,
      ...PASTIMES.map((name) =>
        defineAction<Shop>({ name, act: () => undefined })
      ),
    ],
  }),
  watchFaults: ({ faults }) => faults.watch(FAULT),
  faults: {
    [FAULT]: {
      fault: 'transaction-failure',
      boundary: 'shop to database',
      level: 'ordinary',
      contract: 'The database can refuse any save.',
    },
  },
  invariants: [],
  settle: async () => undefined,
  maxSteps: 12,
});

async function strikesOf(strategy: ExplorationStrategy) {
  const { tally } = await exploreWithinBounds(shop, {
    seed: 'armed',
    strategies: [strategy],
    batches: 8,
    scenariosPerBatch: 10,
    schedulesPerBase: 0,
    auditShare: 0,
  });
  const count = (feature: string): number => tally.features.get(feature) ?? 0;
  return { armed: count(`act:${FAULT}`), struck: count(`fired:${FAULT}`) };
}

test.each(['stateful', 'broad', 'faults'] as const)(
  '%s leads an armed fault to the step it strikes',
  async (strategy) => {
    const { armed, struck } = await strikesOf(strategy);
    expect(armed).toBeGreaterThan(20);
    expect(struck / armed).toBeGreaterThan(0.6);
  }
);
