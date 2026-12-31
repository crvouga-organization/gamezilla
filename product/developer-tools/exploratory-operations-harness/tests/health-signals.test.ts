import { expect, test } from 'bun:test';
import { NO_VOLUME } from '@product/exploratory-testing-harness/generation';
import type { HealthFacts } from '../src/health-signals';
import { healthSignals, shouldRestart } from '../src/health-signals';
import { workflowRun } from './fake-github';
import {
  finding,
  generation,
  HEALTHY,
  hoursAgo,
  RECENT_GENERATIONS,
  state,
} from './health-facts';
import { NOW } from './surroundings';

function unhealthy(facts: HealthFacts): readonly string[] {
  return healthSignals(facts).flatMap(({ name, healthy }) =>
    healthy ? [] : [name]
  );
}

const last = (changes: Parameters<typeof generation>[1]) =>
  state([...RECENT_GENERATIONS.slice(0, -1), generation(20, changes)]);
const failedRun = () =>
  workflowRun({ conclusion: 'failure', updated_at: hoursAgo(0.5) });
const judged = (kind: string) =>
  Array.from({ length: 5 }, () => finding([`finding:${kind}`]));

test('a system that explores, checks and fixes is healthy', () => {
  expect(unhealthy(HEALTHY)).toEqual([]);
});

test('nothing is expected of a system that was switched on a moment ago', () => {
  const fresh: HealthFacts = {
    ...HEALTHY,
    state: null,
    exploration: [],
    regression: [],
    findings: [],
    healthRuns: 5,
  };
  expect(unhealthy(fresh)).toEqual([]);
  expect(unhealthy({ ...fresh, healthRuns: 6 })).toEqual([
    'Exploration runs',
    'Regression testing runs',
    'Exploration remembers what it learned',
  ]);
});

test.each<readonly [string, Partial<HealthFacts>]>([
  [
    'The workflows are switched on',
    { switchedOff: ['verify-exploratory-testing.yml (disabled_inactivity)'] },
  ],
  [
    'Exploration runs',
    { exploration: [workflowRun({ updated_at: hoursAgo(6) })] },
  ],
  [
    'Exploration runs succeed',
    {
      exploration: [
        failedRun(),
        failedRun(),
        workflowRun({ updated_at: hoursAgo(1) }),
        failedRun(),
      ],
    },
  ],
  [
    'Regression testing runs',
    { regression: [workflowRun({ updated_at: hoursAgo(7) })] },
  ],
  [
    'Real browsers are compared with the simulated one',
    { contracts: [workflowRun({ updated_at: hoursAgo(49) })] },
  ],
  ['Real browsers are compared with the simulated one', { contracts: [] }],
  ['Lanes and runners survive', { state: last({ lanes: { crashed: 30 } }) }],
  ['Lanes and runners survive', { state: last({ lostRunners: 2 }) }],
  [
    'Exploration keeps its speed',
    {
      state: last({
        volume: { ...NO_VOLUME, laneMs: 28_800_000, commands: 10_000 },
      }),
    },
  ],
  [
    'Every invariant is checked daily',
    {
      state: state(RECENT_GENERATIONS, {
        coverage: { 'services/purse': { 'act:pay': [90, 20] } },
      }),
    },
  ],
  [
    'Replays are checked for determinism',
    {
      state: state(
        RECENT_GENERATIONS.map((recent) => ({
          ...recent,
          volume: { ...recent.volume, determinismAudits: 0 },
        }))
      ),
    },
  ],
  [
    'The simulation is compared with a real stack',
    {
      state: state(
        RECENT_GENERATIONS.map((recent) => ({ ...recent, comparisons: {} }))
      ),
    },
  ],
  [
    'The simulation is compared with a real stack',
    { state: last({ comparisons: { inconclusive: 60 } }) },
  ],
  [
    'Findings get a classification',
    {
      findings: [finding(['finding:unconfirmed'], { createdAt: hoursAgo(80) })],
    },
  ],
  [
    'Confirmed product bugs get fixed',
    {
      findings: [
        finding(['finding:product-bug'], { createdAt: hoursAgo(200) }),
      ],
    },
  ],
  [
    'Closed findings are checked on main',
    {
      findings: [
        finding(['finding:product-bug'], {
          state: 'closed',
          closedAt: hoursAgo(30),
        }),
      ],
    },
  ],
  [
    'Findings become issues',
    {
      state: state(RECENT_GENERATIONS, {
        sightings: {
          ['f'.repeat(16)]: {
            occurrences: 40,
            runs: 13,
            lastSeen: hoursAgo(1),
            lastSha: 'c'.repeat(40),
          },
        },
      }),
    },
  ],
  ['Findings are worth reading', { findings: judged('false-positive') }],
  ['Exploration remembers what it learned', { state: null }],
])('%s: a breach is noticed, and only that', (name, change) => {
  expect(unhealthy({ ...HEALTHY, ...change })).toEqual([name]);
});

test('a target nobody explores is noticed together with its invariants', () => {
  expect(
    unhealthy({
      ...HEALTHY,
      state: state(RECENT_GENERATIONS, { coverage: {} }),
    })
  ).toEqual([
    'Every target is explored daily',
    'Every invariant is checked daily',
  ]);
});

test('coverage is not judged before exploration had a day', () => {
  const young = state(RECENT_GENERATIONS, { coverage: {} });
  expect(
    unhealthy({
      ...HEALTHY,
      state: { ...young, history: { ...young.history, since: hoursAgo(5) } },
    })
  ).toEqual([]);
});

test('a first run that is still going is no reason to worry', () => {
  const contracts = [workflowRun({ status: 'in_progress', conclusion: null })];
  expect(unhealthy({ ...HEALTHY, contracts })).toEqual([]);
});

test('no comparison is expected where nothing runs on a real stack', () => {
  const [target] = HEALTHY.targets;
  if (target === undefined) throw new Error('the healthy facts have a target');
  expect(
    unhealthy({
      ...HEALTHY,
      targets: [{ ...target, fidelities: ['in-process'] }],
      state: state(
        RECENT_GENERATIONS.map((recent) => ({ ...recent, comparisons: {} }))
      ),
    })
  ).toEqual([]);
});

test('an unfiled sighting that stopped appearing no longer fails health, while a recent one still does', () => {
  const fingerprint = 'f'.repeat(16);
  const sighting = (lastSeen: string) =>
    state(RECENT_GENERATIONS, {
      sightings: {
        [fingerprint]: {
          occurrences: 40,
          runs: 13,
          lastSeen,
          lastSha: 'c'.repeat(40),
        },
      },
    });
  const penultimateEndedAt = RECENT_GENERATIONS.at(-2)?.endedAt ?? '';
  expect(
    unhealthy({ ...HEALTHY, state: sighting(penultimateEndedAt) })
  ).toEqual(['Findings become issues']);
  expect(unhealthy({ ...HEALTHY, state: sighting(hoursAgo(3)) })).toEqual([]);
  expect(
    unhealthy({
      ...HEALTHY,
      state: state([generation(20)], {
        sightings: {
          [fingerprint]: {
            occurrences: 40,
            runs: 13,
            lastSeen: hoursAgo(3),
            lastSha: 'c'.repeat(40),
          },
        },
      }),
    })
  ).toEqual(['Findings become issues']);
});

test('exploration restarts only when none is active and none started lately', () => {
  const ended = (hours: number) => workflowRun({ created_at: hoursAgo(hours) });
  expect(shouldRestart([], NOW)).toBe(true);
  expect(shouldRestart([ended(4)], NOW)).toBe(true);
  expect(shouldRestart([ended(2)], NOW)).toBe(false);
  expect(shouldRestart([ended(0.5)], NOW)).toBe(false);
  expect(
    shouldRestart(
      [ended(4), workflowRun({ status: 'queued', created_at: hoursAgo(5) })],
      NOW
    )
  ).toBe(false);
});

test('a seeded network effect cannot replace a recent targeted delivery and recovery', () => {
  const signals = (swept: number, recovered: number) =>
    unhealthy({
      ...HEALTHY,
      targets: HEALTHY.targets.map((target) => ({
        ...target,
        networks: ['ordinary'],
      })),
      state: state(RECENT_GENERATIONS, {
        coverage: {
          'services/purse': {
            'inv:purse.keeps-coins': [1, 20],
            'wire:lost': [1, 20],
            'swept:network': [1, swept],
            'recovered:network': [1, recovered],
          },
        },
      }),
    });
  const gap = ['Every fault fires and is followed by a command daily'];
  expect(signals(0, 20)).toEqual(gap);
  expect(signals(20, 0)).toEqual(gap);
  expect(signals(20, 20)).toEqual([]);
});

test('an old fault and a recent command only count together when adjacent in a recent scenario', () => {
  const targets = HEALTHY.targets.map((target) => ({
    ...target,
    actions: ['pay', 'lost'],
    faults: ['lost'],
  }));
  const signals = ({
    when = 20,
    fired = 20,
    swept = 20,
    phase = 20,
    recovery = 20,
  } = {}) =>
    unhealthy({
      ...HEALTHY,
      targets,
      state: state(RECENT_GENERATIONS, {
        coverage: {
          'services/purse': {
            'act:pay': [1, 20],
            'inv:purse.keeps-coins': [1, 20],
            'act:lost': [1, 20],
            'watch:lost': [1, 20],
            'site:lost': [1, 20],
            'fired:lost': [1, fired],
            'swept:lost': [1, swept],
            'site:lost@before-ack': [1, 20],
            'swept:lost@before-ack': [1, phase],
            'recovered:lost': [1, 20],
            'recovered:lost@before-ack': [1, recovery],
            'pair:lost>pay': [1, when],
          },
        },
      }),
    });
  const gap = ['Every fault fires and is followed by a command daily'];
  expect(signals({ when: 0 })).toEqual(gap);
  expect(signals({ fired: 0 })).toEqual(gap);
  expect(signals({ swept: 0 })).toEqual(gap);
  expect(signals({ phase: 0 })).toEqual(gap);
  expect(signals({ recovery: 0 })).toEqual(gap);
  expect(signals()).toEqual([]);
});
