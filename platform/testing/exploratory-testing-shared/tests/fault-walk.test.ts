import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { createRng } from '@platform/test-runtime-shared/rng';
import { exploreWithinBounds } from '../src/bounded-exploration';
import { exploratoryScenarios } from '../src/exploratory-scenarios';
import type { ExplorationStrategy } from '../src/strategies';
import { planExploration } from '../src/strategies';
import { tallyTarget } from './shared-tally-target';

const target = tallyTarget(null);

test('the first fault batch exercises a fault even on a two-step budget', async () => {
  const { tally } = await exploreWithinBounds(
    { ...target, maxSteps: 2 },
    { seed: 'pull-request', batches: 1, scenariosPerBatch: 4 }
  );
  expect(tally.strategies['faults']).toBe(4);
  expect(tally.features.get('act:restartServer')).toBe(6);
  expect(tally.features.get('swept:restartServer')).toBe(1);
  expect(tally.features.get('swept:network')).toBe(1);
  expect(tally.faultSearch).toMatchObject({ explored: 2, fired: 2 });
  expect(tally.applied).toBe(8);
});

function withImpossibleFault() {
  const { actions } = target;
  const restart = actions.find(({ name }) => name === 'restartServer');
  return {
    ...target,
    actions: [
      ...actions,
      { ...present(restart, 'tally can restart'), name: 'losePower' },
    ],
  };
}

test('a fault is followed by real work, preferring an unseen pair, and replays', async () => {
  const seen = new Map([['pair:restartServer>leave', 100]]);
  const untried = withImpossibleFault();
  const plan = planExploration('faults', {
    target: untried,
    seen,
    rng: createRng(1),
    corpus: [],
  });
  const draws = exploratoryScenarios(
    untried,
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

test('a fault that nothing followed yet is injected again, with work behind it', async () => {
  const seen = new Map([['act:restartServer', 100]]);
  const plan = planExploration('faults', {
    target,
    seen,
    rng: createRng(1),
    corpus: [],
  });
  const sample = gen(
    exploratoryScenarios(target, { ...plan, maxSteps: 2 }, null, seen)
  );
  const rng = createRng(4);
  for (let run = 0; run < 40; run++) {
    const { scenario } = await sample(rng).execute();
    const [first, second] = scenario.steps.map(({ action }) => action);
    expect(first).toBe('restartServer');
    expect(['add', 'leave', 'show']).toContain(second ?? 'nothing');
  }
});

async function stepsAfterFaults(strategy: ExplorationStrategy) {
  const next: string[] = [];
  for (let seed = 0; seed < 20; seed++) {
    const rng = createRng(seed);
    const seen = new Map<string, number>();
    const plan = planExploration(strategy, { target, seen, rng, corpus: [] });
    const sample = gen(exploratoryScenarios(target, plan, null, seen));
    for (let run = 0; run < 5; run++) {
      const { scenario } = await sample(rng).execute();
      const names = scenario.steps.map(({ action }) => action);
      const at = names.indexOf('restartServer');
      const isLastPossible = at === plan.maxSteps - 1;
      if (at >= 0 && !isLastPossible) next.push(names[at + 1] ?? 'nothing');
    }
  }
  return next;
}

test.each(['stateful', 'broad', 'races', 'rare'] as const)(
  '%s lets work follow a fault that nothing followed yet',
  async (strategy) => {
    const next = await stepsAfterFaults(strategy);
    expect(next.length).toBeGreaterThan(10);
    expect([...new Set(next)].sort()).toEqual(['add', 'leave']);
  }
);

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

const subject = {
  ...target,
  invariants: target.invariants.map((rule) =>
    rule.timing === 'settled' ? { ...rule, trust: 'proven' as const } : rule
  ),
};

test('a network profile needs a targeted delivery and recovery on the same replay', async () => {
  const disabled = await exploreWithinBounds(subject, {
    ...PROBE_BOUNDS,
    schedulesPerBase: 0,
  });
  expect(disabled.problems).toContain(
    `${target.id}: no confirmed sweep for network`
  );
  const healthy = await exploreWithinBounds(subject, PROBE_BOUNDS);
  expect(healthy.tally.features.get('swept:network')).toBe(1);
  expect(healthy.tally.features.get('recovered:network')).toBe(1);
  const unchecked = await exploreWithinBounds(
    {
      ...subject,
      async play(...args) {
        const outcome = await subject.play(...args);
        if (!outcome.scenario.decisions?.network?.picks.length) return outcome;
        return { ...outcome, checks: {} };
      },
    },
    PROBE_BOUNDS
  );
  expect(unchecked.tally.features.get('recovered:restartServer')).toBe(1);
  expect(unchecked.tally.features.has('recovered:network')).toBe(false);
  expect(unchecked.problems).toContain(
    `${target.id}: no checked recovery after network`
  );
});

test('a confirmed sweep cannot borrow recovery checks from the original walk', async () => {
  const healthy = await exploreWithinBounds(subject, PROBE_BOUNDS);
  expect(healthy.tally.features.get('recovered:restartServer')).toBe(1);
  let runs = 0;
  const { tally, problems } = await exploreWithinBounds(
    {
      ...subject,
      async play(...args) {
        const outcome = await subject.play(...args);
        if (++runs === 1) return outcome;
        return {
          ...outcome,
          checks: { ...outcome.checks, 'tally.agrees-in-the-end': 0 },
        };
      },
    },
    PROBE_BOUNDS
  );
  expect(tally.checks['tally.agrees-in-the-end']).toBe(1);
  expect(tally.faultSearch).toMatchObject({ fired: 2, recovered: 0 });
  expect(tally.features.has('recovered:restartServer')).toBe(false);
  expect(problems).toContain(
    `${target.id}: no checked recovery after restartServer`
  );
});

test('a short fault probe keeps the generated walk and checks recovery after the injection', async () => {
  const full = await exploreWithinBounds(target, PROBE_BOUNDS);
  const { tally } = await exploreWithinBounds(target, {
    ...PROBE_BOUNDS,
    faultProbeSteps: 2,
  });
  expect(tally.applied).toBeGreaterThan(2);
  expect(tally.applied).toBe(full.tally.applied);
  expect(tally.sweptSteps).toBe(5);
  expect(full.tally.sweptSteps).toBeGreaterThan(tally.sweptSteps);
  expect(tally.features.get('swept:restartServer')).toBe(1);
  expect(tally.checks['tally.agrees-in-the-end']).toBe(3);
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
    candidates: 25,
    explored: 2,
    fired: 2,
  });
  expect(tally.sweptSteps).toBe(tally.applied + 1 + 2);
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
    explored: 2,
    fired: 1,
    unconfirmed: 1,
  });
  expect(tally.features.has('swept:restartServer')).toBe(false);
  expect(tally.features.get('swept:network')).toBe(1);
  expect(tally.sweptSteps).toBe(5);
  expect(problems).toContain(
    `${target.id}: no confirmed sweep for restartServer`
  );
});
