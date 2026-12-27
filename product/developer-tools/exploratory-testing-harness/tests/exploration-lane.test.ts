import { describe, expect, test } from 'bun:test';
import {
  readReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { explorationInput } from '../src/exploration-input';
import type { LaneAssignment } from '../src/exploration-lane';
import { exploreLane } from '../src/exploration-lane';
import type { LaneReport } from '../src/exploration-report';
import { readLaneReport } from '../src/exploration-report';
import { usableRegressions } from '../src/usable-corpus';
import { OVERFILLED_GARAGE, SOUND_GARAGE } from './garage-target';

const SHA = 'a'.repeat(40);
const READ_MS = 5;
const MINUTES = 0.5;
const SHORT_MINUTES = 0.05;

const INPUT = explorationInput(
  {
    campaign: 'test',
    profile: 'quick',
    sha: SHA,
    startedAt: '2026-12-22T00:00:00.000Z',
    minutes: MINUTES,
    shards: 1,
    known: [],
    emphasis: {},
    comparisons: [],
  },
  null
);

const SHORT_INPUT = { ...INPUT, minutes: SHORT_MINUTES };

const NO_ALARMS = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

type Watched = {
  readonly report: LaneReport;
  readonly saved: readonly LaneReport[];
  readonly started: number;
};

async function explore(
  target: ScenarioTarget,
  changes: Partial<LaneAssignment> = {},
  stopAfterBatches = Number.POSITIVE_INFINITY
): Promise<Watched> {
  const saved: LaneReport[] = [];
  const seen = { reads: 0, started: 0 };
  const report = await exploreLane(
    {
      lane: 's1l1r1',
      group: 'test',
      targets: [target],
      candidates: [],
      input: INPUT,
      runtime: 'bun',
      synthetic: true,
      ...changes,
    },
    {
      clock: { now: () => ++seen.reads * READ_MS },
      timers: NO_ALARMS,
      stopRequested: () => seen.started >= stopAfterBatches,
      started: () => {
        seen.started += 1;
      },
      save: (checkpoint) => saved.push(checkpoint),
    }
  );
  return { report, saved, started: seen.started };
}

describe('one exploration lane', () => {
  test('explores until its time is up and leaves checkpoints', async () => {
    const { report, saved } = await explore(SOUND_GARAGE);
    expect(report.end).toBe('finished');
    expect(report.findings).toEqual([]);
    expect(report.targets['test/garage']?.scenarios).toBeGreaterThan(20);
    expect(report.corpus.length).toBeGreaterThan(0);
    expect(saved.length).toBeGreaterThan(0);
    for (const checkpoint of saved) expect(checkpoint.end).toBe('running');
    expect(readLaneReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
  });

  test('stops at the next batch when it is asked to', async () => {
    const { report, started } = await explore(SOUND_GARAGE, {}, 2);
    expect(report.end).toBe('stopped');
    expect(started).toBe(2);
    expect(report.batches).toBe(2);
  });

  test('saves a finding the moment it is made', async () => {
    const { report, saved } = await explore(OVERFILLED_GARAGE);
    expect(report.findings.length).toBeGreaterThan(0);
    expect(saved[0]?.findings).toHaveLength(1);
  });
});

test('a single new command after a passing regression reaches a deeper defect', async () => {
  const target = {
    ...OVERFILLED_GARAGE,
    maxSteps: 1,
    actions: OVERFILLED_GARAGE.actions.filter(({ name }) => name === 'enter'),
  };
  const enter = { action: 'enter', args: [] };
  const regression: Scenario = {
    target: target.id,
    fidelity: 'in-process',
    input: null,
    seed: 995,
    network: null,
    decisions: null,
    steps: [enter, enter, enter],
  };
  expect((await replayScenario(target, regression, null)).failure).toBeNull();
  const { report } = await explore(target, { regressions: [regression] }, 2);
  expect(report.targets[target.id]?.strategies['mutation']).toBeGreaterThan(0);
  expect(report.findings).toHaveLength(1);
  const { scenario } = readReplay(report.findings[0]);
  expect(scenario.steps).toEqual([enter, enter, enter, enter]);
  expect(
    (await replayScenario(target, scenario, null)).failure?.invariant
  ).toBe('garage.within-capacity');
  expect(
    (await replayScenario(SOUND_GARAGE, scenario, null)).failure
  ).toBeNull();
  const control = await explore(target, {}, 2);
  expect(control.report.findings).toEqual([]);
});

describe('what earlier exploration left behind', () => {
  test('a candidate is reported again only while it still fails', async () => {
    const { report } = await explore(OVERFILLED_GARAGE, { input: SHORT_INPUT });
    const candidates = report.findings;
    expect(candidates.length).toBeGreaterThan(0);
    const again = await explore(OVERFILLED_GARAGE, {
      candidates,
      input: SHORT_INPUT,
    });
    expect(again.report.findings.slice(0, candidates.length)).toEqual([
      ...candidates,
    ]);
    const fixed = await explore(SOUND_GARAGE, {
      candidates,
      input: SHORT_INPUT,
    });
    expect(fixed.report.findings).toEqual([]);
  });

  test('a candidate somebody already tracks is only counted', async () => {
    const { report } = await explore(OVERFILLED_GARAGE, { input: SHORT_INPUT });
    const known = report.findings.flatMap(
      (finding) => readReplay(finding).fingerprint ?? []
    );
    expect(known.length).toBeGreaterThan(0);
    const again = await explore(OVERFILLED_GARAGE, {
      candidates: report.findings,
      input: { ...SHORT_INPUT, known },
    });
    expect(again.report.findings).toEqual([]);
    expect(Object.keys(again.report.recurrences).sort()).toEqual(
      [...known].sort()
    );
  });

  test('a stored scenario that no longer fits is left out', async () => {
    const { report } = await explore(SOUND_GARAGE, { input: SHORT_INPUT });
    const entry = {
      id: 'gone',
      features: ['act:fly'],
      scenario: {
        target: 'test/garage',
        fidelity: 'in-process',
        seed: 1,
        input: null,
        network: null,
        steps: [{ action: 'fly', args: [] }],
        decisions: null,
      },
    } as const;
    const next = await explore(SOUND_GARAGE, {
      input: { ...SHORT_INPUT, corpus: [entry] },
    });
    expect(next.report.end).toBe('finished');
    expect(next.report.findings).toEqual([]);
    expect(next.report.corpus.length).toBe(report.corpus.length);
  });
});

test('a lane only branches from compatible in-process recordings with commands', () => {
  const seed: Scenario = {
    target: SOUND_GARAGE.id,
    fidelity: 'in-process',
    input: null,
    seed: 7,
    network: null,
    decisions: null,
    steps: [{ action: 'enter', args: [] }],
  };
  const seeds = usableRegressions(
    [
      seed,
      { ...seed, steps: [] },
      { ...seed, target: 'elsewhere' },
      { ...seed, fidelity: 'localhost' },
      { ...seed, steps: [{ action: 'removed', args: [] }] },
    ],
    [SOUND_GARAGE]
  );
  expect([...seeds.entries()]).toEqual([[seed.target, [seed]]]);
});
