import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { createRng } from '@platform/test-runtime-shared/rng';
import { exploreWithinBounds } from '../src/bounded-exploration';
import { exploratoryScenarios } from '../src/exploratory-scenarios';
import { planExploration } from '../src/strategies';
import { tallyTarget } from './shared-tally-target';

const target = tallyTarget(null);

test('the first fault batch exercises a fault even on a two-step budget', async () => {
  const { tally } = await exploreWithinBounds(
    { ...target, maxSteps: 2 },
    { seed: 'pull-request', batches: 1, scenariosPerBatch: 4 }
  );
  expect(tally.strategies['faults']).toBe(4);
  expect(tally.features.get('act:restartServer')).toBe(5);
  expect(tally.features.get('swept:restartServer')).toBe(1);
  expect(tally.faultSearch).toMatchObject({ explored: 1, fired: 1 });
  expect(tally.applied).toBe(8);
});

test('a fault is followed by real work, preferring an unseen pair, and replays', async () => {
  const seen = new Map([['pair:restartServer>leave', 100]]);
  const plan = planExploration('faults', {
    target,
    seen,
    rng: createRng(1),
    corpus: [],
  });
  const draws = exploratoryScenarios(
    target,
    { ...plan, maxSteps: 2 },
    null,
    seen
  );
  const rng = createRng(9);
  const sample = gen(draws);
  for (let run = 0; run < 8; run++) {
    const outcome = await sample(rng).execute();
    expect(outcome.scenario.steps.map(({ action }) => action)).toEqual([
      'restartServer',
      'add',
    ]);
    expect(outcome.failure).toBeNull();
    expect(await replayScenario(target, outcome.scenario, null)).toEqual(
      outcome
    );
  }
});

test('a fault at the end of one run cannot borrow work from the next', async () => {
  const { problems, tally } = await exploreWithinBounds(
    { ...target, maxSteps: 1 },
    {
      seed: 'pull-request',
      strategies: ['faults'],
      batches: 1,
      scenariosPerBatch: 50,
    }
  );
  expect(tally.features.has('act:restartServer')).toBe(true);
  expect(tally.features.has('act:add')).toBe(true);
  expect(problems).toContain(
    `${target.id}: no ordinary command followed restartServer`
  );
});

test('a strategy restriction takes precedence over the opening fault batch', async () => {
  const { tally } = await exploreWithinBounds(target, {
    seed: 'no faults',
    strategies: ['baseline'],
    batches: 1,
    scenariosPerBatch: 4,
  });
  expect(tally.strategies).toEqual({ baseline: 4 });
  expect(tally.features.has('act:restartServer')).toBe(false);
});

test('a fault fired during a walk cannot stand in for a targeted injection', async () => {
  const { tally, problems } = await exploreWithinBounds(
    { ...target, maxSteps: 2 },
    {
      seed: 'pull-request',
      batches: 1,
      scenariosPerBatch: 4,
      schedulesPerBase: 0,
    }
  );
  expect(tally.features.get('act:restartServer')).toBe(4);
  expect(tally.features.get('fired:restartServer')).toBe(4);
  expect(tally.faultSearch.explored).toBe(0);
  expect(problems).toContain(
    `${target.id}: no confirmed sweep for restartServer`
  );
});

const PROBE_BOUNDS = {
  seed: 'fault probe',
  strategies: ['faults'],
  batches: 1,
  scenariosPerBatch: 1,
  auditShare: 0,
} as const;

test('a short fault probe keeps the generated walk and checks recovery after the injection', async () => {
  const full = await exploreWithinBounds(target, PROBE_BOUNDS);
  const { tally } = await exploreWithinBounds(target, {
    ...PROBE_BOUNDS,
    faultProbeSteps: 2,
  });
  expect(tally.applied).toBeGreaterThan(2);
  expect(tally.applied).toBe(full.tally.applied);
  expect(tally.sweptSteps).toBe(3);
  expect(full.tally.sweptSteps).toBeGreaterThan(tally.sweptSteps);
  expect(tally.features.get('swept:restartServer')).toBe(1);
  expect(tally.checks['tally.agrees-in-the-end']).toBe(2);
});

test('a probe uses the full walk if the only accepted offer comes late', async () => {
  const { tally } = await exploreWithinBounds(
    {
      ...target,
      accepts: (step) => target.accepts(step) && step.args[0] !== 'unavailable',
      play: async (...args) => {
        const outcome = await target.play(...args);
        const timeline = outcome.timeline.map((entry, at) => {
          if (at === outcome.timeline.length - 1) return entry;
          return {
            ...entry,
            sites: { restartServer: [{ args: ['unavailable'] }] },
          };
        });
        return { ...outcome, timeline };
      },
    },
    { ...PROBE_BOUNDS, faultProbeSteps: 2 }
  );
  expect(tally.faultSearch).toMatchObject({
    candidates: 1,
    explored: 1,
    fired: 1,
  });
  expect(tally.sweptSteps).toBe(tally.applied + 1);
});

test('an unconfirmed short probe spends its replay without earning coverage', async () => {
  const { tally, problems } = await exploreWithinBounds(
    {
      ...target,
      play: async (...args) => {
        const outcome = await target.play(...args);
        const timeline = outcome.timeline.map((entry) => ({
          ...entry,
          sites: {
            restartServer:
              entry.sites?.['restartServer']?.filter((site) => !site.fired) ??
              [],
          },
        }));
        return { ...outcome, timeline };
      },
    },
    { ...PROBE_BOUNDS, faultProbeSteps: 2 }
  );
  expect(tally.faultSearch).toMatchObject({
    explored: 1,
    fired: 0,
    unconfirmed: 1,
  });
  expect(tally.sweptSteps).toBe(3);
  expect(problems).toContain(
    `${target.id}: no confirmed sweep for restartServer`
  );
});
