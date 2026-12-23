import { describe, expect, test } from 'bun:test';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineProperty } from '@pkgs/harness-root-shared-ts/define-property';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { ExploreFailedError } from '@pkgs/harness-root-shared-ts/explore';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { dec, exampleApp, inc } from './example-app';

const app = exampleApp();

describe('explore / randomActions (defineAction only)', () => {
  test('example: scripted apply then read', async () => {
    await using s = await app.run({ seed: 1 });
    await s.apply(inc, 2);
    await s.apply(dec, 1);
    expect(await s.read((c) => c.n)).toBe(1);
  });

  test('monkey: randomActions walk holds properties', async () => {
    await using s = await app.run({ seed: 7 });
    const w = await s.randomActions({ steps: 40 });
    expect(w.violations).toEqual([]);
    expect(w.count).toBe(40);
    expect(Object.keys(w.coverage.actions).length).toBeGreaterThan(0);
  });

  test('explore: multi-episode search holds properties', async () => {
    const report = await app.explore({
      seed: 99,
      episodes: 8,
      steps: 30,
    });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    expect(report.coverage.actions['inc'] ?? 0).toBeGreaterThan(0);
  });

  test('same seed → identical walk choices', async () => {
    async function choices(seed: number): Promise<string> {
      await using s = await app.run({ seed });
      const w = await s.randomActions({ steps: 20 });
      return JSON.stringify(w.steps);
    }
    expect(await choices(123)).toBe(await choices(123));
  });
});

describe('explore vacuity detection', () => {
  test('fails loudly with vacuity when a property is never exercised', async () => {
    const blockedAction = defineAction({
      name: 'neverEnabled',
      enabled: () => false,
      act: () => undefined,
    });
    const inertProperty = defineProperty({
      name: 'neverChecked',
      check: () => undefined,
    });
    const stalled = defineSystem({
      name: 'stalled-app',
      create: () => ({ value: 0 }),
      runtimes: [
        defineRuntime({
          default: true,
          name: 'virtual',
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: [blockedAction],
      properties: [inertProperty],
    });
    let caught: unknown;
    try {
      await stalled.explore({ seed: 1, episodes: 3, steps: 5 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ExploreFailedError);
    if (caught instanceof ExploreFailedError) {
      expect(caught.report.ok).toBe(false);
      expect(caught.report.vacuity).toEqual(['neverChecked']);
    }
  });
});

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
  if (error instanceof AggregateError) {
    expect(error.errors).toHaveLength(2);
    expect(String(error.errors[0])).toContain('invalid initial state');
    expect(String(error.errors[1])).toBe('Error: cleanup');
  }
  expect(released).toEqual([1, 2]);
});

test('a failing walk replays with its original entropy and counts the failing transition', async () => {
  const draws: number[] = [];
  const system = defineSystem({
    name: 'seed replay',
    runtimes: [virtual],
    create(session) {
      return { draw: session.ports.random };
    },
    actions: [
      defineAction({
        name: 'draw',
        act(s: { draw: () => number }) {
          draws.push(s.draw());
        },
      }),
    ],
    properties: [
      defineProperty<{ draw: () => number }>({
        name: 'after draw',
        check(_s, _model, action) {
          if (action) throw new Error('failure');
        },
      }),
    ],
  });
  for (const seed of [71, '71', 9007199254740993n]) {
    await using run = await system.run({ seed });
    const walk = await run.randomActions({ steps: 3 });
    expect(walk.count).toBe(1);
    expect(walk.violations).toHaveLength(1);
    const replay = await system.replay(walk);
    expect(replay.failures[0]?.error).toBe(walk.violations[0]?.error);
    expect(draws.at(-1)).toBe(draws.at(-2));
  }
  expect(new Set(draws).size).toBe(3);
});

test('shrinking cannot substitute an unrelated exception for the defect', async () => {
  const system = defineSystem({
    name: 'shrink',
    runtimes: [virtual],
    create: () => ({}),
    actions: [
      defineAction({
        name: 'write',
        sample: () => () => 9,
        act(_s: object, n: number) {
          throw new Error(n === 0 ? 'invalid input' : 'lost write');
        },
      }),
    ],
  });
  const error = await system
    .explore({ episodes: 5, steps: 3 })
    .catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(ExploreFailedError);
  if (error instanceof ExploreFailedError) {
    expect(error.report.episodes).toBe(1);
    expect(error.report.failures[0]?.repro.steps).toEqual([
      { action: 'write', args: [9] },
    ]);
  }
});

test('walk and replay count the same distinct observed states and actions', async () => {
  await using run = await app.run({ seed: 123 });
  const walk = await run.randomActions({ actions: [inc], steps: 4 });
  expect(walk.coverage.states.size).toBe(5);
  expect(walk.transitions[0]?.before).toEqual({ n: 0, values: {} });
  expect((await app.replay(walk)).coverage).toEqual({
    states: 5,
    actions: { inc: 4 },
  });
});
