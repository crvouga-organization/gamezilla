import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { exploratoryScenarios } from '@platform/exploratory-testing-shared/exploratory-scenarios';
import { exploreSchedules } from '@platform/exploratory-testing-shared/schedule-exploration';
import { planExploration } from '@platform/exploratory-testing-shared/strategies';
import { crash } from '@platform/room-harness/room-actions';
import { ROOM, ROOM_TARGET } from '@platform/room-harness/system';
import {
  roomLifecycle,
  useRoomWorld,
} from '@platform/room-harness/testing/steps';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import {
  expectFailedThen,
  expectRegression,
  expectSameReplay,
  loadStory,
  recordFeature,
} from './record-feature';

const FEATURE = 'platform/room/specs/match-recovery.feature';
const STORY = 'Returning keeps all time left when the match became unavailable';
const run = await loadStory('@platform/room-harness', FEATURE, STORY);
const authored = (target: typeof ROOM_TARGET) =>
  recordFeature({
    run,
    lifecycle: roomLifecycle(target),
    reset: useRoomWorld,
    script: (world) => world,
  });

test('the room feature records the same effects and checks as replay', async () => {
  const result = await authored(ROOM_TARGET);
  expect(result.failure).toBeNull();

  expect(result.timeline.map((step) => step.action)).toEqual([
    'addClient',
    'addClient',
    'recoverAll',
    'pauseNetwork',
    'pauseNetwork',
    'domain',
    'stopAsRoomChangeCounts',
    'elapse',
    'serverRestart',
    'resumeNetwork',
    'resumeNetwork',
  ]);
  expect(
    result.timeline.find((step) => step.action === 'elapse')?.args
  ).toEqual([2000]);
  expect(result.decisions.sent.length).toBeGreaterThan(0);
  expect(result.features).toContain('fired:stopAsRoomChangeCounts');
  expect(result.checks['room.recovers-to-agreement']).toBe(1);
  expect(result.checks['room.every-event-has-one-command']).toBe(
    result.timeline.length + 1
  );

  await expectSameReplay(ROOM_TARGET, result);
});

test('a room that loses a phone during recovery fails the example, exploration and regression', async () => {
  const broken = systemTarget({
    ...ROOM,
    settle: async (probe) => {
      await ROOM.settle?.(probe);
      const first = present(
        probe.surface.clients.keys().next().value,
        'one client'
      );
      await probe.run.apply(crash, first);
    },
  });
  const result = await authored(broken);
  const failure = present(result.failure, 'a missing client after recovery');
  expect(failure).toMatchObject({
    phase: 'settle',
    invariant: 'room.recovers-to-agreement',
  });

  await expectRegression(STORY, result, broken, ROOM_TARGET);

  const plan = planExploration('baseline', {
    target: broken,
    rng: createRng(12),
    seen: new Map(),
    corpus: [],
  });
  const draw = gen(
    exploratoryScenarios(broken, { ...plan, maxSteps: 4 }, null)
  );
  const walk = await draw(createRng(12)).execute();
  expect(walk.failure?.fingerprint).toBe(failure.fingerprint);
}, 30000);

const wrongClock = await loadStory(
  '@platform/room-harness',
  FEATURE,
  STORY,
  (source) =>
    source.replace(
      'Then White has 4 seconds left',
      'Then White has 2 seconds left'
    )
);
test('a mistaken Then includes the interrupted command and recovery in its replay', async () => {
  useRoomWorld();
  const scenario = await expectFailedThen(
    ROOM_TARGET,
    wrongClock,
    'Then White has 2 seconds left and Black has 4 seconds left'
  );
  expect(scenario.steps.map(({ action }) => action)).toContain(
    'stopAsRoomChangeCounts'
  );
  expect(scenario.steps.at(-1)?.action).toBe('resumeNetwork');
});

const tap = (clientId: string) => ({
  action: 'domain',
  args: [
    { clientId, payload: { payload: {}, type: 'game-room-cmd/take-one' } },
  ],
});

test('after a welcome crash only commands for the stopped client are skipped', async () => {
  const result = await replayScenario(
    ROOM_TARGET,
    {
      target: ROOM_TARGET.id,
      fidelity: 'in-process',
      seed: 1140422738,
      input: { clientCount: 1, mildFaults: false },
      network: null,
      decisions: null,
      steps: [
        {
          action: 'armCrashAt',
          args: [{ clientId: 'spec0', event: 'afterNextWelcome' }],
        },
        { action: 'addSpectator', args: [] },
        tap('spec0'),
        tap('c0'),
      ],
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.features).toContain('fired:armCrashAt');
  expect(result.timeline[0]?.sites?.['armCrashAt']).toEqual([]);
  expect(result.timeline[1]?.sites?.['armCrashAt']).toContainEqual({
    args: [{ clientId: 'spec0', event: 'afterNextWelcome' }],
    placement: 'before',
    fired: true,
  });
  expect(result.commands).toMatchObject({ skipped: 1, applied: 3 });
  expect(result.scenario.steps.at(-1)).toEqual(tap('c0'));
});

const setup = {
  target: ROOM_TARGET.id,
  fidelity: 'in-process',
  seed: 42,
  input: { clientCount: 2, mildFaults: false },
  network: null,
  decisions: null,
} as const;

test('a command exposes every catalogued room fault to an injection sweep', async () => {
  const base = await replayScenario(
    ROOM_TARGET,
    {
      ...setup,
      steps: [tap('c0')],
    },
    null
  );
  expect(base.failure).toBeNull();
  const faults = ROOM_TARGET.actions.filter(({ fault }) => fault);
  const report = await exploreFaults({
    target: ROOM_TARGET,
    base,
    maxReplays: 256,
    limits: null,
    expired: () => false,
  });
  expect(report.complete).toBe(true);
  expect(report.failures).toEqual([]);
  expect(report.fired).toBe(report.candidates);
  for (const { name } of faults)
    expect(report.byFault[name]?.fired).toBeGreaterThan(0);
}, 120_000);

test('a sweep can arm the first welcome before any socket is connected', async () => {
  const base = await replayScenario(
    ROOM_TARGET,
    {
      ...setup,
      input: { clientCount: 0, mildFaults: false },
      steps: [{ action: 'addSpectator', args: [] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  const report = await exploreFaults({
    target: ROOM_TARGET,
    base,
    only: 'armCrashAt',
    maxReplays: 8,
    limits: null,
    expired: () => false,
  });
  expect(report).toMatchObject({
    complete: true,
    candidates: 1,
    fired: 1,
    failures: [],
  });
});

test('a single commit acknowledging a command only crashes its client once', async () => {
  const commit = { clientId: 'c0', event: 'afterNextCommitted' };
  const result = await replayScenario(
    ROOM_TARGET,
    {
      ...setup,
      steps: [
        { action: 'armCrashAt', args: [commit] },
        {
          action: 'armCrashAt',
          args: [{ clientId: 'c0', event: 'afterNextCommandAck' }],
        },
        tap('c0'),
      ],
    },
    null
  );
  expect(result.failure).toBeNull();
  const fired = result.timeline.flatMap(
    ({ sites }) =>
      sites?.['armCrashAt']
        ?.filter((site) => site.fired)
        .map((site) => site.args) ?? []
  );
  expect(fired).toEqual([[commit]]);
});

const applied = (action: string, ...args: JsonValue[]) => ({
  action,
  args,
  fired: true,
});
const ignored = (action: string, ...args: JsonValue[]) => ({
  action,
  args,
  fired: false,
});

test('a repeated or ineffective room fault has no confirmation', async () => {
  const profile = {
    clientId: 'c0',
    faults: { latencyMeanMs: 5, latencyJitterMs: 5, dropProbability: 0.05 },
  };
  const cases = [
    applied('setFaults', profile),
    ignored('setFaults', profile),
    applied('asymmetricLink', 'c0'),
    ignored('asymmetricLink', 'c0'),
    ignored('pauseNetwork', 'c0'),
    applied('pauseNetwork', 'c1'),
    ignored('hostileClient', { clientId: 'c1', kind: 'malformed' }),
    applied('down', 'c1'),
    applied('partition', 'c0'),
    ignored('restoreNetwork'),
    applied('disconnect', 'c0'),
    ignored('hostileClient', { clientId: 'c0', kind: 'malformed' }),
    applied('hostileClient', { clientId: 'c1', kind: 'malformed' }),
    applied('crash', 'c0'),
    ignored('crash', 'c0'),
    applied('clearLocalData', 'c0'),
    applied('serverCrash'),
    ignored('serverRestart'),
    applied('serverKill'),
  ];
  const steps = cases.map(({ action, args }) => ({ action, args }));
  const result = await replayScenario(ROOM_TARGET, { ...setup, steps }, null);
  expect(result.failure).toBeNull();
  expect(result.commands.skipped).toBe(0);
  const names = ROOM_TARGET.actions
    .filter(({ fault }) => fault)
    .map(({ name }) => name)
    .sort();
  for (const { sites, step } of result.timeline) {
    expect(Object.keys(sites ?? {}).sort()).toEqual(names);
    const expected = present(cases[step], 'the attempted step');
    const fired = Object.entries(sites ?? {}).flatMap(([action, records]) =>
      records.filter((site) => site.fired).map(({ args }) => ({ action, args }))
    );
    expect(fired).toEqual(
      expected.fired ? [{ action: expected.action, args: expected.args }] : []
    );
  }
  const first = result.timeline.at(0)?.sites;
  expect(first?.['setFaults']).toContainEqual({
    args: [profile],
    placement: 'initial',
  });
  expect(first?.['setFaults']).not.toContainEqual({
    args: [profile],
    placement: 'after',
  });
  expect(result.timeline.at(-1)?.sites?.['serverCrash']).toEqual([]);
});

test('the room search reaches every round of a long match and combines races within budget', async () => {
  const pair = { action: 'together', args: [[tap('c0'), tap('c1')]] };
  const steps = Array.from({ length: 20 }, () => pair);
  const reached = new Set<number>();
  let paired = 0;
  const report = await exploreSchedules({
    target: ROOM_TARGET,
    scenario: { ...setup, steps },
    deviations: 2,
    maxSchedules: 40,
    expired: () => false,
    limits: null,
    observe: ({ timeline, decisions }) => {
      const changes = decisions.schedule.filter(({ index }) => index > 0);
      if (changes.length === 2) paired++;
      for (const { step, choices } of timeline)
        if (changes.some(({ at }) => at >= choices.from && at < choices.to))
          reached.add(step);
    },
  });
  expect(report).toMatchObject({ explored: 40, failures: [], complete: false });
  expect(reached.size).toBe(steps.length);
  expect(paired).toBeGreaterThan(0);
});
