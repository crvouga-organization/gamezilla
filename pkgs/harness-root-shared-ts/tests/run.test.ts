import { expect, test } from 'bun:test';
import {
  PropertyViolation,
  transitionCoverage,
} from '@pkgs/harness-root-shared-ts/checkpoint';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineProperty } from '@pkgs/harness-root-shared-ts/define-property';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { runEvidence } from '@pkgs/harness-root-shared-ts/evidence';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';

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
