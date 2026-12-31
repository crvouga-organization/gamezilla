import { expect, test } from 'bun:test';
import {
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { exploreWithinBounds } from '@platform/exploratory-testing-shared/bounded-exploration';
import { exploratoryScenarios } from '@platform/exploratory-testing-shared/exploratory-scenarios';
import { minimize } from '@platform/exploratory-testing-shared/minimize';
import { planExploration } from '@platform/exploratory-testing-shared/strategies';
import { assertProperty } from '@platform/property-shared/assert-property';
import { withoutAmbientAccess } from '@platform/test-runtime-shared/ambient-guard';
import {
  type Transition,
  transitionCoverage,
} from '@platform/test-runtime-shared/checkpoint';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { createRng } from '@platform/test-runtime-shared/rng';
import fc from 'fast-check';
import { counterTarget, dec, type ExampleApp, inc } from './example-app';

const target = counterTarget();
const setup = {
  fidelity: 'in-process',
  seed: 1,
  network: null,
  input: null,
  decisions: null,
} as const;
const seeds = fc.integer({ min: 0, max: 2 ** 31 - 1 });

function generated(seed: number, maxSteps: number) {
  const rng = createRng(seed);
  const plan = planExploration('stateful', {
    target,
    rng,
    seen: new Map(),
    corpus: [],
  });
  return gen(exploratoryScenarios(target, { ...plan, maxSteps }, null))(
    rng
  ).execute();
}

test('the same seed repeats the chosen commands, observations and checks', async () => {
  await assertProperty(
    'scenario generation repeats',
    fc.asyncProperty(
      seeds,
      fc.integer({ min: 1, max: 40 }),
      async (seed, steps) => {
        const first = await generated(seed, steps);
        expect(first.failure).toBeNull();
        expect(first.checks['nonNegative']).toBe(first.commands.applied);
        expect(await generated(seed, steps)).toEqual(first);
      }
    )
  );
});

test('a serialized scenario plays the same commands with the same results', async () => {
  await assertProperty(
    'scenario replay reproduces',
    fc.asyncProperty(seeds, async (seed) => {
      const first = await generated(seed, 25);
      expect(first.failure).toBeNull();
      const saved = readReplay(
        JSON.parse(JSON.stringify(scenarioReplay(first.scenario, null)))
      );
      expect(await replayScenario(target, saved.scenario, null)).toEqual(first);
    })
  );
});

test('a full 40-step scenario runs under the ambient access trap', async () => {
  const outcome = await withoutAmbientAccess(() => generated(2, 40));
  expect(outcome.failure).toBeNull();
  expect(outcome.commands.applied).toBe(40);
  expect(outcome.checks['nonNegative']).toBe(40);
});

test('bounded exploration exercises all commands and properties', async () => {
  const { problems, tally } = await exploreWithinBounds(target, {
    seed: '99',
    batches: 2,
    scenariosPerBatch: 10,
    strategies: ['stateful'],
  });
  expect(problems).toEqual([]);
  expect(tally.scenarios).toBe(20);
  expect(tally.applied).toBeGreaterThanOrEqual(8 * 30);
  expect(tally.checks['nonNegative']).toBe(tally.applied);
});

test('an exploration goes on until it has performed every action, but not forever', async () => {
  const explored = async (celebratesFrom: number) => {
    const celebrates = defineAction<ExampleApp>({
      name: 'celebrates',
      enabled: ({ n }) => n >= celebratesFrom,
      act: () => undefined,
    });
    const { problems, tally } = await exploreWithinBounds(
      counterTarget({ actions: [inc, dec, celebrates] }),
      {
        seed: 'late',
        batches: 1,
        furtherBatches: 6,
        scenariosPerBatch: 1,
        strategies: ['sprint'],
      }
    );
    return { problems, batches: tally.batches };
  };
  const late = await explored(5);
  expect(late.problems).toEqual([]);
  expect(late.batches).toBeGreaterThan(1);
  expect(await explored(Number.POSITIVE_INFINITY)).toEqual({
    problems: ['test/counter: celebrates was never performed'],
    batches: 7,
  });
});

test('a blocked action cannot earn credit for an unused property', async () => {
  const blocked = counterTarget({ actions: [dec] });
  const { problems, tally } = await exploreWithinBounds(blocked, {
    seed: '1',
    batches: 1,
    scenariosPerBatch: 3,
  });
  expect(tally.checks['nonNegative']).toBe(0);
  expect(problems).toContain('test/counter: nonNegative was never evaluated');
  expect(problems).toContain('test/counter: dec was never performed');
});

test('authored commands read the same values and cover the same states on replay', async () => {
  const runs: (readonly Transition[])[] = [];
  const app = counterTarget({
    settle: ({ evidence }) => {
      runs.push(evidence().transitions);
    },
  });
  await using script = await app.open(setup);
  await script.apply(inc, 2);
  await script.apply(dec, 1);
  expect(await script.read((c) => c.n)).toBe(1);
  await script.apply(inc, 2);
  await script.apply(inc, 1);
  const first = await script.finish();
  expect(first.failure).toBeNull();
  expect(await replayScenario(app, first.scenario, null)).toEqual(first);
  expect(runs).toHaveLength(2);
  expect(runs[0]).toEqual(runs[1]);
  for (const transitions of runs) {
    expect(transitions[0]?.before).toEqual({ n: 0, values: {} });
    const { states, actions } = transitionCoverage(transitions);
    expect(states.size).toBe(5);
    expect(actions).toEqual({ inc: 3, dec: 1 });
  }
});

test('replay keeps the failing step and its property check', async () => {
  const failure = await replayScenario(
    target,
    {
      ...setup,
      target: target.id,
      steps: [
        { action: 'inc', args: [1] },
        { action: 'dec', args: [2] },
        { action: 'inc', args: [3] },
      ],
    },
    null
  );
  expect(failure.failure).toMatchObject({
    invariant: 'nonNegative',
    step: 1,
    action: 'dec',
  });
  expect(failure.scenario.steps).toHaveLength(2);
  expect(failure.checks['nonNegative']).toBe(2);
  const again = await replayScenario(target, failure.scenario, null);
  expect(again.failure?.fingerprint).toBe(failure.failure?.fingerprint ?? '');
});

test('minimization cannot substitute a different exception for a lost write', async () => {
  const write = defineAction({
    name: 'write',
    act(_s: ExampleApp, n: number) {
      throw new Error(n === 0 ? 'invalid input' : 'lost write');
    },
  });
  const app = counterTarget({ actions: [write] });
  const outcome = await replayScenario(
    app,
    {
      ...setup,
      target: app.id,
      steps: [{ action: 'write', args: [9] }],
    },
    null
  );
  expect(outcome.failure?.message).toBe('lost write');
  const reduced = await minimize({
    target: app,
    outcome,
    maxReplays: 100,
    expired: () => false,
    limits: null,
  });
  expect(reduced.outcome.scenario.steps).toEqual([
    { action: 'write', args: [1] },
  ]);
  expect(reduced.outcome.failure?.message).toBe('lost write');
});

test.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
  'bounded exploration rejects %s batches, scenarios per batch or steps',
  async (invalid) => {
    const budget = { seed: '1', batches: 1, scenariosPerBatch: 1 };
    await expect(
      exploreWithinBounds(target, { ...budget, batches: invalid })
    ).rejects.toThrow('batches');
    await expect(
      exploreWithinBounds(target, { ...budget, scenariosPerBatch: invalid })
    ).rejects.toThrow('scenarios per batch');
    await expect(
      exploreWithinBounds({ ...target, maxSteps: invalid }, budget)
    ).rejects.toThrow('steps');
    await expect(
      exploreWithinBounds(target, { ...budget, faultProbeSteps: invalid })
    ).rejects.toThrow('fault probe');
  }
);
