import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import {
  readReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  answerIsLost,
  statementFails,
} from '@platform/matchmaking-harness/database-trouble';
import { deviceRange } from '@platform/matchmaking-harness/devices';
import {
  changeRange,
  requestArrivesAgain,
  wait,
} from '@platform/matchmaking-harness/matchmaking-actions';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@platform/matchmaking-harness/system';

const invalidSteps: readonly ScenarioStep[] = [
  { action: 'wait', args: [] },
  { action: 'wait', args: [{ person: 'alice', range: 10 }] },
  { action: 'wait', args: [{ person: 'alice', rating: null, range: -2 }] },
  {
    action: 'wait',
    args: [{ person: 'alice', rating: 10, range: 50, via: 'unknown' }],
  },
  {
    action: 'stop',
    args: [{ person: 'alice', whose: { of: 'nobody', back: 0 } }],
  },
  {
    action: 'stop',
    args: [{ person: 'bob', whose: { of: 'alice', back: -1 } }],
  },
  { action: 'changeRange', args: [{ person: 'bob' }] },
  { action: 'setAvailable', args: [{ person: 'alice', available: 1 }] },
  { action: 'setRestriction', args: [{ people: ['alice'], restricted: true }] },
  { action: 'connection', args: [{ person: 'bob', connected: 'no' }] },
  { action: 'ready', args: [-1] },
  { action: 'pairUp', args: [1.5] },
  { action: 'pairUpEverywhere', args: [0] },
  { action: 'requestArrivesAgain', args: [1, 0, 'unknown'] },
  { action: 'httpStatus', args: ['alice'] },
  { action: 'statementFails', args: [] },
  { action: 'answerIsLost', args: [0] },
];

for (const step of invalidSteps) {
  test(`rejects a malformed matchmaking replay before execution: ${JSON.stringify(step)}`, () => {
    expect(MATCHMAKING_TARGET.accepts(step)).toBe(false);
  });
}

test('replay preserves growing ranges, missing ratings, earlier waits and fault defaults', () => {
  const steps: readonly ScenarioStep[] = [
    {
      action: 'wait',
      args: [{ person: 'alice', rating: null, range: -1, pool: null }],
    },
    {
      action: 'stop',
      args: [{ person: 'bob', whose: { of: 'alice', back: 1 } }],
    },
    { action: 'requestArrivesAgain', args: [0, 2, 'computer'] },
    { action: 'answerIsLost', args: [] },
    { action: 'statementFails', args: [1, 2] },
  ];
  for (const step of steps) expect(MATCHMAKING_TARGET.accepts(step)).toBe(true);
});

test('a lost commit reply, a failed statement and a delayed retry survive JSON replay', async () => {
  await using script = await MATCHMAKING_TARGET.open(
    matchmakingSetup('delayed retry')
  );
  await script.apply(answerIsLost);
  await script.apply(wait, { person: 'alice', rating: 1500, range: 5 });
  await script.apply(statementFails, 1);
  await script.apply(changeRange, { person: 'alice', range: 200 });
  await script.apply(changeRange, { person: 'alice', range: 5 });
  await script.apply(requestArrivesAgain, 1, 2);
  expect(await script.read(deviceRange, { person: 'alice' })).toBe(5);
  const first = await script.finish();
  expect(first.failure).toBeNull();
  const { scenario } = readReplay(JSON.parse(JSON.stringify(first.scenario)));
  const replay = await replayScenario(MATCHMAKING_TARGET, scenario, null);
  expect(executionDigest(replay)).toBe(executionDigest(first));
  expect(replay.commands.skipped).toBe(0);
});

test('a queue join and pairing expose every observed SQL position and committed reply', async () => {
  const target = MATCHMAKING_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      ...matchmakingSetup('database sweep'),
      steps: [
        { action: 'wait', args: [{ person: 'alice', rating: 1500, range: 5 }] },
        { action: 'wait', args: [{ person: 'bob', rating: 1500, range: 5 }] },
        { action: 'pairUp', args: [1] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  for (const only of ['statementFails', 'answerIsLost']) {
    const placements = base.timeline.flatMap(
      (step) => step.sites?.[only] ?? []
    );
    expect(placements.length).toBeGreaterThan(0);
    const result = await exploreFaults({
      target,
      base,
      only,
      maxReplays: 500,
      expired: () => false,
      limits: null,
    });
    expect(result.failures.map((o) => o.failure)).toEqual([]);
    expect(result.complete).toBe(true);
    expect(result.fired).toBe(placements.length);
    if (only === 'answerIsLost')
      expect(result.byPhase).toMatchObject([
        { action: only, phase: 'before-ack', fired: placements.length },
      ]);
  }
}, 60000);

test('every link and online route can drop or repeat the accepted search', async () => {
  const target = MATCHMAKING_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      ...matchmakingSetup('links', { servers: 2 }),
      steps: [
        { action: 'wait', args: [{ person: 'alice', rating: 1500, range: 5 }] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  for (const [only, count] of [
    ['connection', 20],
    ['requestArrivesAgain', 6],
  ] as const) {
    const result = await exploreFaults({
      target,
      base,
      only,
      maxReplays: count,
      limits: null,
      expired: () => false,
    });
    expect(result.failures.map((o) => o.failure)).toEqual([]);
    expect(result).toMatchObject({
      complete: true,
      candidates: count,
      fired: count,
    });
    if (only === 'requestArrivesAgain')
      expect(result.byPhase).toMatchObject([
        { action: only, phase: 'retry', fired: count },
      ]);
  }
});
