import { describe, expect, test } from 'bun:test';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

type Counter = { n: number };
const inc = defineAction({
  name: 'inc',
  act: (counter: Counter, by: number) => {
    counter.n += by;
  },
});

type Model = { seen: number };

type Lifecycle = {
  setups: number;
  checks: number;
  lastSeen: number;
  lastActionName: string | null;
};

function lifecycleSystem(counts: Lifecycle) {
  return defineSystem({
    name: 'lifecycle',
    create: () => ({ n: 0 }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [inc],
    properties: [
      defineProperty({
        name: 'lifecycle',
        setup: (s: Counter): Model => {
          counts.setups += 1;
          return { seen: s.n };
        },
        check: (_s: Counter, model: Model, action) => {
          counts.checks += 1;
          counts.lastActionName = action?.name ?? null;
          counts.lastSeen = model.seen + 1;
          return { seen: counts.lastSeen };
        },
      }),
    ],
  });
}

describe('property setup / check / dispose', () => {
  test('setup once, check each checkpoint with action, dispose check on dispose', async () => {
    const counts: Lifecycle = {
      setups: 0,
      checks: 0,
      lastSeen: -1,
      lastActionName: null,
    };
    const sys = lifecycleSystem(counts);

    const steps = 20;
    {
      await using s = await sys.run({ seed: 1 });
      expect(counts.setups).toBe(1);
      expect(counts.checks).toBe(1);
      expect(counts.lastActionName).toBe(null);

      for (let i = 0; i < steps; i++) {
        await s.apply(inc, 1);
      }
      expect(counts.setups).toBe(1);
      expect(counts.checks).toBe(1 + steps);
      expect(counts.lastActionName === 'inc').toBe(true);
      expect(inc.is({ name: 'inc', args: [1] })).toBe(true);
      expect(inc.is(null)).toBe(false);
    }

    expect(counts.checks).toBe(1 + steps + 1);
    expect(counts.lastActionName).toBe(null);
    expect(counts.lastSeen).toBe(1 + steps + 1);
  });
});
