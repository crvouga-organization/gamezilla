import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { exploratoryScenarios } from '@pkgs/exploratory-testing-shared-ts/exploratory-scenarios';
import { planExploration } from '@pkgs/exploratory-testing-shared-ts/strategies';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import { wait } from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import { delegating } from '@pkgs/matchmaking-root-harness-ts/matchmaking-world';
import {
  MATCHMAKING,
  MATCHMAKING_TARGET,
  matchmakingDefinition,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';
import {
  matchmakingLifecycle,
  useMatchmakingWorld,
} from '@pkgs/matchmaking-root-harness-ts/testing/steps';
import {
  expectFailedThen,
  expectRegression,
  expectSameReplay,
  loadStory,
  recordFeature,
} from '@pkgs/regression-testing-harness-ts/record-feature';

const FEATURE = 'specs/matchmaking/rating-ranges.feature';
const SOURCE = await Bun.file(
  new URL(`../../../${FEATURE}`, import.meta.url)
).text();
const STORY = 'Two waits accept a 60 point difference after one second';
const run = loadStory(
  '@pkgs/matchmaking-root-harness-ts',
  FEATURE,
  SOURCE,
  STORY
);
const authored = (target: typeof MATCHMAKING_TARGET) =>
  recordFeature({
    run,
    lifecycle: matchmakingLifecycle(target),
    reset: useMatchmakingWorld,
    script: (world) => world.s,
  });

test('the matchmaking feature records the same effects and checks as replay', async () => {
  const result = await authored(MATCHMAKING_TARGET);
  expect(result.failure).toBeNull();

  expect(result.timeline.map((step) => step.action)).toEqual([
    'wait',
    'wait',
    'elapse',
  ]);
  expect(result.virtualMs).toBe(1000);
  for (const { id, timing } of MATCHMAKING.invariants)
    expect(result.checks[id]).toBe(timing === 'step' ? 4 : 1);

  await expectSameReplay(MATCHMAKING_TARGET, result);
});

const broken = systemTarget(
  matchmakingDefinition(MATCHMAKING.id, {
    serverOf: (server) => ({
      ...delegating(server),
      tick: async () => ({ matches: 0, passes: 0, partitions: 0 }),
    }),
  })
);

test('skipping pairing in recovery fails the example, exploration and regression', async () => {
  const result = await authored(broken);
  const failure = present(result.failure, 'a compatible pair must be matched');
  expect(failure).toMatchObject({
    phase: 'settle',
    invariant: 'matchmaking.compatible-people-get-matched',
  });

  await expectRegression(STORY, result, broken, MATCHMAKING_TARGET);

  const plan = planExploration('mutation', {
    target: broken,
    rng: createRng(1),
    seen: new Map(),
    corpus: [result.scenario],
  });
  const draw = gen(
    exploratoryScenarios(broken, { ...plan, maxSteps: 4 }, null)
  );
  const walk = await draw(createRng(1)).execute();
  expect(walk.scenario.steps.slice(0, 3)).toEqual([...result.scenario.steps]);
  expect(walk.scenario.steps.length).toBeGreaterThan(
    result.scenario.steps.length
  );
  expect(walk.failure?.fingerprint).toBe(failure.fingerprint);
}, 30000);

test('a group of four requires four mutually compatible waits to trigger the recovery check', async () => {
  for (const count of [3, 4]) {
    await using script = await broken.open(matchmakingSetup('groups of four'));
    for (const person of ['alice', 'bob', 'carol', 'dave'].slice(0, count))
      await script.apply(wait, {
        person,
        rating: 1000,
        range: 50,
        groupSize: 4,
      });
    const { failure } = await script.finish();
    if (count === 3) expect(failure).toBeNull();
    else
      expect(failure).toMatchObject({
        phase: 'settle',
        invariant: 'matchmaking.compatible-people-get-matched',
      });
  }
});

const tooSoon = loadStory(
  '@pkgs/matchmaking-root-harness-ts',
  FEATURE,
  SOURCE.replace('When 1 second passes', 'When 0 seconds pass'),
  STORY
);
test('a mistaken Then includes the replay up to the premature range check', async () => {
  useMatchmakingWorld();
  const scenario = await expectFailedThen(
    MATCHMAKING_TARGET,
    tooSoon,
    'Then Alice and Bob accept each other'
  );
  expect(scenario.steps.at(-1)).toEqual({ action: 'elapse', args: [0] });
});
