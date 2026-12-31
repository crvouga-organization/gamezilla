import { expect, test } from 'bun:test';
import {
  PropertyViolation,
  transitionCoverage,
} from '@platform/test-runtime-shared/checkpoint';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { runEvidence } from '@platform/test-runtime-shared/evidence';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

const virtual = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime(),
});

test('failed initialization releases every session resource exactly once', async () => {
  const released: number[] = [];
  const system = defineSystem({
    name: 'broken',
    runtimes: [virtual],
    create(session) {
      session.onDispose(() => {
        released.push(1);
        throw new Error('cleanup');
      });
      session.onDispose(() => {
        released.push(2);
      });
      return {};
    },
    properties: [
      defineProperty<object>({
        name: 'boot',
        check() {
          throw new Error('invalid initial state');
        },
      }),
    ],
  });
  const error = await system
    .run({ seed: 1 })
    .catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(AggregateError);
  if (error instanceof AggregateError)
    expect(error.errors.map(String)).toEqual([
      expect.stringContaining('invalid initial state'),
      'Error: cleanup',
    ]);
  expect(released).toEqual([1, 2]);
});

test('what a world still owes is done before the next action begins', async () => {
  const order: string[] = [];
  const owing = defineRuntime({
    default: true,
    name: 'owing',
    create: () =>
      virtualTimeRuntime({
        beforeAct: async () => {
          order.push('owed');
        },
      }),
  });
  const act = defineAction({
    name: 'act',
    enabled: () => {
      order.push('may it');
      return true;
    },
    act() {
      order.push('acted');
    },
  });
  const system = defineSystem({
    name: 'owes',
    runtimes: [owing],
    create: () => ({}),
    observe: () => ({}),
    actions: [act],
    properties: [],
  });
  await using run = await system.run({ seed: 1 });

  await run.apply(act);

  expect(order).toEqual(['owed', 'may it', 'acted']);
});

test('the failing transition keeps its draw, seed type and property check', async () => {
  const draw = defineAction({
    name: 'draw',
    act(s: { draw: () => number; value: number }) {
      s.value = s.draw();
    },
  });
  const system = defineSystem({
    name: 'seed replay',
    runtimes: [virtual],
    create: (session) => ({ draw: session.ports.random, value: 0 }),
    observe: (s) => ({ value: s.value }),
    actions: [draw],
    properties: [
      defineProperty<{ draw: () => number; value: number }>({
        name: 'after draw',
        check(_s, _model, action) {
          if (action) throw new Error('failure');
        },
      }),
    ],
  });
  const attempt = async (seed: string | number | bigint) => {
    await using run = await system.run({ seed });
    const error = await run.apply(draw).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(PropertyViolation);
    expect(error).toMatchObject({ property: 'after draw', at: 1 });
    const { transitions, steps, checks } = runEvidence(run);
    expect(steps).toEqual([{ action: 'draw', args: [] }]);
    expect(checks).toEqual({ 'after draw': 1 });
    expect(transitionCoverage(transitions).actions).toEqual({ draw: 1 });
    return transitions[0]?.after['value'];
  };
  const draws = new Set<unknown>();
  for (const seed of [71, '71', 9007199254740993n]) {
    const first = await attempt(seed);
    expect(typeof first).toBe('number');
    expect(await attempt(seed)).toBe(first);
    draws.add(first);
  }
  expect(draws.size).toBe(3);
});
