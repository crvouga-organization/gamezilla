import { describe, expect, test } from 'bun:test';
import {
  explorationEfficiency,
  exploredVolume,
  withGeneration,
} from '../src/exploration-history';
import type { LaneReport, ShardReport } from '../src/exploration-report';
import {
  mergeGeneration,
  readExplorationState,
} from '../src/exploration-state';

const SHA = 'c'.repeat(40);
const RUN = {
  campaign: 'c1',
  profile: 'quick',
  sha: SHA,
  startedAt: '2026-12-22T00:00:00.000Z',
  endedAt: '2026-12-22T00:30:00.000Z',
  url: 'https://example.test/runs/1',
  lostRunners: 0,
  comparisons: { agrees: 3 },
} as const;

function scenario(seed: number) {
  return {
    target: 'test/garage',
    fidelity: 'in-process',
    seed,
    input: null,
    network: null,
    steps: [{ action: 'enter', args: [] }],
    decisions: null,
  } as const;
}

function finding(fingerprint: string) {
  return {
    schema: 'exploratory-finding',
    version: 1,
    replay: {
      schema: 'scenario-replay',
      version: 1,
      fingerprint,
      scenario: scenario(1),
    },
  };
}

function lane(changes: Partial<LaneReport> = {}): LaneReport {
  return {
    lane: 's1l1r1',
    group: 'test',
    seed: 'c1/s1l1r1',
    startedAt: RUN.startedAt,
    endedAt: RUN.endedAt,
    end: 'finished',
    batches: 2,
    targets: {
      'test/garage': {
        batches: 2,
        scenarios: 100,
        shrinkScenarios: 5,
        applied: 400,
        skipped: 10,
        idle: 20,
        virtualMs: 9_000,
        elapsedMs: 1_000,
        schedules: 7,
        independentSchedules: 3,
        determinismAudits: 4,
        checks: { 'garage.within-capacity': 400 },
        strategies: { broad: 100 },
        features: { 'act:enter': 300, 'act:leave': 100, 'state:cars=few': 9 },
      },
    },
    corpus: [],
    findings: [],
    recurrences: {},
    problem: null,
    ...changes,
  };
}

function shard(...lanes: readonly LaneReport[]): ShardReport {
  return {
    schema: 'exploration-shard',
    version: 1,
    sha: SHA,
    shard: '1',
    startedAt: RUN.startedAt,
    endedAt: RUN.endedAt,
    yielded: false,
    lanes: [...lanes],
  };
}

describe('merging what the runners found', () => {
  test('volumes add up and coverage counts each feature once', () => {
    const { generation } = mergeGeneration(
      null,
      [shard(lane(), lane({ lane: 's1l2r1' })), shard(lane())],
      RUN
    );
    expect(generation.generation).toBe(1);
    expect(generation.lanes).toEqual({ finished: 3 });
    expect(generation.runners).toBe(2);
    expect(generation.volume).toMatchObject({
      runnerMs: 2 * 30 * 60_000,
      laneMs: 3 * 30 * 60_000,
      scenarioMs: 3_000,
      scenarios: 300,
      commands: 1_200,
      invariantChecks: 1_200,
      determinismAudits: 12,
      novel: 3,
    });
    expect(generation.coverage).toEqual({ act: 2, state: 1 });
  });

  test('only what no earlier generation saw counts as new', () => {
    const first = mergeGeneration(null, [shard(lane())], RUN);
    const second = mergeGeneration(first.state, [shard(lane())], RUN);
    expect(first.generation.volume.novel).toBe(3);
    expect(second.generation.volume.novel).toBe(0);
    expect(second.state.coverage['test/garage']?.['act:enter']).toEqual([
      600, 2,
    ]);
    expect(second.state.history.months).toMatchObject([
      { period: '2026-12', generations: 2, volume: { scenarios: 200 } },
    ]);
  });

  test('a corpus entry that adds nothing is dropped, and a broken one is ignored', () => {
    const entry = (seed: number, features: readonly string[]) => ({
      id: String(seed),
      scenario: scenario(seed),
      features,
    });
    const { state } = mergeGeneration(
      null,
      [
        shard(
          lane({
            corpus: [
              entry(1, ['act:enter', 'act:leave']),
              entry(2, ['act:enter']),
              { id: 'broken' },
            ],
          })
        ),
      ],
      RUN
    );
    expect(state.corpus.map(({ id }) => id)).toEqual(['1']);
  });
});

test('replays around a batch count as time in scenarios', () => {
  const report = lane();
  const targets = Object.fromEntries(
    Object.entries(report.targets).map(([id, target]) => [
      id,
      { ...target, searchMs: 500 },
    ])
  );
  const { generation } = mergeGeneration(null, [shard(lane({ targets }))], RUN);
  expect(generation.volume.scenarioMs).toBe(1_500);
});

describe('what a generation says about failures', () => {
  test('one defect found by several lanes is one finding', () => {
    const { findings, state } = mergeGeneration(
      null,
      [
        shard(
          lane({ findings: [finding('f1')], recurrences: { f1: 4 } }),
          lane({ findings: [finding('f1'), finding('f2')] })
        ),
      ],
      RUN
    );
    expect(findings).toHaveLength(2);
    expect(state.candidates).toHaveLength(2);
    expect(state.sightings['f1']).toEqual({
      occurrences: 6,
      runs: 1,
      lastSeen: RUN.endedAt,
      lastSha: SHA,
    });
  });

  test('a lane that broke is a problem, not a finding', () => {
    const { generation, findings } = mergeGeneration(
      null,
      [shard(lane({ end: 'hung', problem: 'the lane stopped responding' }))],
      RUN
    );
    expect(findings).toEqual([]);
    expect(generation.lanes).toEqual({ hung: 1 });
    expect(generation.problems).toEqual([
      's1l1r1: the lane stopped responding',
    ]);
  });
});

test('the state survives being stored', () => {
  const { state } = mergeGeneration(
    null,
    [shard(lane({ findings: [finding('f1')] }))],
    RUN
  );
  expect(readExplorationState(JSON.parse(JSON.stringify(state)))).toEqual(
    state
  );
  expect(() => readExplorationState({ ...state, version: 2 })).toThrow();
});

test('the history keeps recent runs in full and older ones as totals', () => {
  const { generation } = mergeGeneration(null, [shard(lane())], RUN);
  let history = withGeneration(null, generation);
  for (let day = 1; day < 200; day++)
    history = withGeneration(history, {
      ...generation,
      startedAt: new Date(
        Date.parse(RUN.startedAt) + day * 86_400_000
      ).toISOString(),
    });
  expect(history.since).toBe(RUN.startedAt);
  expect(history.recent).toHaveLength(150);
  expect(history.days).toHaveLength(200);
  expect(exploredVolume(history).scenarios).toBe(200 * 100);
});

function minutesAfterTheStart(minutes: number): string {
  return new Date(Date.parse(RUN.startedAt) + minutes * 60_000).toISOString();
}

test('two generations at the same time count once as time explored', () => {
  const history = [
    [0, 60],
    [30, 90],
    [150, 160],
  ].reduce(
    (before: Parameters<typeof withGeneration>[0], [from = 0, to = 0]) =>
      withGeneration(before, {
        ...mergeGeneration(null, [shard(lane(), lane())], RUN).generation,
        startedAt: minutesAfterTheStart(from),
        endedAt: minutesAfterTheStart(to),
        yielded: 1,
      }),
    null
  );
  if (history === null) throw new Error('nothing was explored');
  const now = Date.parse(minutesAfterTheStart(200));
  expect(explorationEfficiency(history, now)).toEqual({
    from: RUN.startedAt,
    uptime: 0.5,
    runnerHours: 1.5,
    lanesPerRunner: 2,
    timeInScenarios: 1_000 / (30 * 60_000),
    statesPerRunnerHour: 2,
    transitionsPerRunnerHour: 0,
    runners: 3,
    stoppedEarly: 3,
    lostRunners: 0,
  });
  expect(explorationEfficiency(history, now + 72 * 3_600_000)).toBeNull();
});
