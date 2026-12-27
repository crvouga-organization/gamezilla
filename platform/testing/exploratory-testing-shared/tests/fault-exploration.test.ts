import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import {
  changeDelivery,
  deliveryChanges,
} from '@platform/deterministic-scenario-shared/network-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { exploreSchedules } from '@platform/exploratory-testing-shared/schedule-exploration';
import { tallyTarget } from './shared-tally-target';

const options = { maxReplays: 200, limits: null, expired: () => false };
const add = { action: 'add', args: ['ann', 1] };
const tick = { action: 'elapse', args: [1] };

function clean(target: ScenarioTarget) {
  return replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 11,
      input: null,
      network: null,
      decisions: {
        schedule: { rest: 'first', picks: [] },
        network: { rest: 'reliable', picks: [] },
      },
      steps: [add, tick, add, tick],
    },
    null
  );
}

test.each([
  ['counts-duplicates', 'tally.counts-once'],
  ['never-retries', 'tally.agrees-in-the-end'],
  ['forgets-acknowledged', 'tally.keeps-acknowledged'],
] as const)(
  'one change to a passing trace exposes %s and replays exactly',
  async (defect, invariant) => {
    const target = tallyTarget(defect);
    const base = await clean(target);
    expect(base.failure).toBeNull();
    const report = await exploreFaults({ ...options, target, base });
    expect(report.complete).toBe(true);
    expect(report.fired).toBeGreaterThan(0);
    expect(report.unconfirmed).toBe(0);
    expect(report.byFault['restartServer']?.fired).toBe(
      base.scenario.steps.length + 1
    );
    const found = report.failures.find(
      (o) => o.failure?.invariant === invariant
    );
    if (!found)
      throw new Error(JSON.stringify(report.failures.map((o) => o.failure)));
    const replay = await replayScenario(target, found.scenario, null);
    expect(replay.failure?.fingerprint).toBe(found.failure?.fingerprint);
    if (defect === 'counts-duplicates') {
      const orders = await exploreSchedules({
        target,
        scenario: found.scenario,
        deviations: 1,
        maxSchedules: 1,
        expired: options.expired,
        limits: null,
      });
      expect(orders.failures[0]?.failure?.invariant).toBe(invariant);
    }
  }
);

test('only messages sent during the workload are candidates, numbered per link through setup', async () => {
  const target = tallyTarget(null);
  const base = await clean(target);
  const link = 'ann>server';
  const adjusted = {
    ...base,
    decisions: {
      ...base.decisions,
      sent: [link, 'other', link, link].map((name, at) => ({
        link: name,
        nth: Math.max(0, at - 1),
        nextChoice: 0,
        latencyMs: 0,
        decision: { deliveries: [0] },
      })),
    },
    timeline: base.timeline
      .slice(0, 1)
      .map((entry) => ({ ...entry, messages: { from: 2, to: 3 } })),
  };
  const changes = deliveryChanges(target, adjusted);
  expect(changes.length).toBeGreaterThan(0);
  for (const { pick } of changes) expect(pick).toMatchObject({ link, nth: 1 });
  const first = changeDelivery(base.scenario, { link, nth: 0, deliveries: [] });
  const second = changeDelivery(first, { link, nth: 1, deliveries: [1, 1] });
  const third = changeDelivery(second, { link, nth: 0, deliveries: [3] });
  expect(third.decisions?.network?.picks).toEqual([
    { link, nth: 1, deliveries: [1, 1] },
    { link, nth: 0, deliveries: [3] },
  ]);
  expect(third.decisions?.schedule).toEqual(base.scenario.decisions?.schedule);
  expect(deliveryChanges({ ...target, networks: {} }, adjusted)).toEqual([]);
});

test('a bounded sweep is deterministic and reports unexplored placements', async () => {
  const target = tallyTarget(null);
  const base = await clean(target);
  async function run() {
    const runs: ScenarioOutcome[] = [];
    const report = await exploreFaults({
      ...options,
      base,
      target,
      maxReplays: 4,
      observe: (o) => runs.push(o),
    });
    expect(report).toMatchObject({
      complete: false,
      explored: 4,
      failures: [],
    });
    return runs.map((o) => o.scenario);
  }
  expect(await run()).toEqual(await run());
  expect(
    await exploreFaults({ ...options, base, target, expired: () => true })
  ).toMatchObject({ complete: false, explored: 0 });
});

test('a lost acknowledgement and a restart together expose lost receipts', async () => {
  const target = tallyTarget('forgets-receipts-on-restart');
  const base = await clean(target);
  const single = await exploreFaults({ ...options, target, base });
  expect(single.complete).toBe(true);
  expect(single.failures).toEqual([]);
  const both = await exploreFaults({
    ...options,
    target,
    base,
    pairs: true,
    maxReplays: 2000,
  });
  expect(both.complete).toBe(true);
  expect(both.paired).toBeGreaterThan(0);
  expect(both.explored).toBe(single.explored + both.paired);
  const lost = both.failures.find(
    (result) => result.failure?.invariant === 'tally.counts-once'
  );
  if (!lost)
    throw new Error(JSON.stringify(both.failures.map((o) => o.failure)));
  expect(
    lost.scenario.steps.some((step) => step.action === 'restartServer')
  ).toBe(true);
  expect(
    lost.scenario.decisions?.network?.picks.some(
      (pick) => pick.deliveries.length === 0
    )
  ).toBe(true);
  const replay = await replayScenario(target, lost.scenario, null);
  expect(replay.failure?.fingerprint).toBe(lost.failure?.fingerprint);
  const bounded = await exploreFaults({
    ...options,
    target,
    base,
    pairs: true,
    maxReplays: 7,
  });
  expect(bounded).toMatchObject({ explored: 7, complete: false });
  expect(bounded.paired).toBeGreaterThan(0);
});

test('a dropped answer can be followed immediately by a restart at the last boundary', async () => {
  const target = tallyTarget('forgets-receipts-on-restart');
  const cleanRun = await clean(target);
  const base = await replayScenario(
    target,
    { ...cleanRun.scenario, steps: [add] },
    null
  );
  const report = await exploreFaults({
    ...options,
    target,
    base,
    pairs: true,
    maxReplays: 1000,
  });
  expect(report.complete).toBe(true);
  const failure = report.failures.find(
    (o) => o.failure?.invariant === 'tally.counts-once'
  );
  expect(failure?.scenario.steps.map((s) => s.action)).toEqual([
    'add',
    'restartServer',
  ]);
  expect(failure?.scenario.decisions?.network?.picks).toContainEqual({
    link: 'server>ann',
    nth: 0,
    deliveries: [],
  });
});

test('pinning one send leaves the other seeded deliveries alone', async () => {
  const target = tallyTarget(null);
  const base = await clean(target);
  const scenario = {
    ...base.scenario,
    decisions: null,
    steps: [add, add],
    network: {
      latencyMeanMs: 0,
      latencyJitterMs: 0,
      reorderWindowMs: 0,
      duplicateProbability: 0,
      dropProbability: 1,
      partitionProbability: 0,
      healProbability: 0,
    },
  };
  const change = changeDelivery(scenario, {
    link: 'ann>server',
    nth: 1,
    deliveries: [1],
  });
  const result = await replayScenario(target, change, null);
  expect(result.decisions.network).toContainEqual({
    link: 'ann>server',
    nth: 0,
    deliveries: [],
  });
  expect(result.decisions.network).toContainEqual({
    link: 'ann>server',
    nth: 1,
    deliveries: [1],
  });
});

test('a missing monitor never falls back to a speculative fault draw', async () => {
  const target = tallyTarget(null);
  const base = await clean(target);
  const report = await exploreFaults({
    ...options,
    target,
    only: 'restartServer',
    base: {
      ...base,
      timeline: base.timeline.map(({ sites: _sites, ...entry }) => entry),
    },
  });
  expect(report).toMatchObject({ complete: false, candidates: 0, explored: 0 });
});

test('a deferred offer must fire during its work before a pair can be scheduled', async () => {
  const target = tallyTarget(null);
  const base = await clean(target);
  const report = await exploreFaults({
    ...options,
    target,
    pairs: true,
    only: 'restartServer',
    base: {
      ...base,
      timeline: base.timeline.map((entry) => ({
        ...entry,
        sites: { restartServer: [{ args: [] }] },
      })),
    },
  });
  expect(report).toMatchObject({
    fired: 0,
    unconfirmed: base.timeline.length,
    paired: 0,
  });
});

test('a second injection that cancels the first cannot confirm the pair', async () => {
  const original = tallyTarget(null);
  const target: ScenarioTarget = {
    ...original,
    async play(...args) {
      const outcome = await original.play(...args);
      const restarts = outcome.timeline.filter(
        (entry) => entry.action === 'restartServer'
      );
      if (restarts.length !== 2) return outcome;
      const timeline = outcome.timeline.map((entry) =>
        entry === restarts[0]
          ? { ...entry, sites: { restartServer: [] } }
          : entry
      );
      return { ...outcome, timeline };
    },
  };
  const base = await clean(target);
  const report = await exploreFaults({
    ...options,
    target,
    base,
    only: 'restartServer',
    pairs: true,
  });
  expect(report.complete).toBe(true);
  expect(report.fired).toBe(base.timeline.length + 1);
  expect(report.paired).toBeGreaterThan(0);
  expect(report.unconfirmed).toBe(report.paired);
});

test('a later hit cannot stand in for the operation that skipped a deferred fault', async () => {
  const original = tallyTarget(null);
  const scenario = (await clean(original)).scenario;
  const restart = { action: 'restartServer', args: [] };
  const base = await replayScenario(
    original,
    { ...scenario, steps: [restart, restart] },
    null
  );
  const target: ScenarioTarget = {
    ...original,
    play: (setup, drive, limits) =>
      original.play(
        setup,
        (session) => {
          let attempt = 0;
          return drive({
            ...session,
            perform: async (step, options) =>
              ++attempt === 2 ? false : session.perform(step, options),
          });
        },
        limits
      ),
  };
  const report = await exploreFaults({
    ...options,
    target,
    only: 'restartServer',
    pairs: true,
    races: true,
    base: {
      ...base,
      timeline: base.timeline.map((entry, i) => ({
        ...entry,
        sites: { restartServer: i === 0 ? [{ args: [] }] : [] },
      })),
    },
  });
  expect(report).toMatchObject({
    explored: 1,
    fired: 0,
    unconfirmed: 1,
    paired: 0,
    raced: 0,
  });
});

test('a restart can race later work while preserving all earlier scheduler choices', async () => {
  const target = tallyTarget(null);
  const scenario = (await clean(target)).scenario;
  const earlier = { at: 0, index: 1 };
  const base = await replayScenario(
    target,
    {
      ...scenario,
      decisions: {
        ...scenario.decisions,
        schedule: { rest: 'first', picks: [earlier] },
      },
    },
    null
  );
  const runs: ScenarioOutcome[] = [];
  const report = await exploreFaults({
    ...options,
    target,
    only: 'restartServer',
    races: true,
    observe: (o) => runs.push(o),
    base: {
      ...base,
      timeline: base.timeline.map((entry, i) => ({
        ...entry,
        sites: {
          restartServer: i === 1 ? [{ args: [], placement: 'after' }] : [],
        },
      })),
    },
  });
  expect(report.raced).toBeGreaterThan(0);
  expect(report.fired).toBe(report.raced + 1);
  expect(report.confirmedRaces).toBe(report.raced);
  for (const run of runs) {
    expect(run.scenario.steps[2]?.action).toBe('restartServer');
    expect(run.decisions.schedule[0]).toMatchObject(earlier);
    expect(
      run.decisions.schedule.slice(0, base.timeline[1]?.choices.to)
    ).toEqual(base.decisions.schedule.slice(0, base.timeline[1]?.choices.to));
  }
});
