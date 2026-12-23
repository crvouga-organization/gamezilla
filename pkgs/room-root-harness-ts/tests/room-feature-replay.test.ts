import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { exploratoryScenarios } from '@pkgs/exploratory-testing-shared-ts/exploratory-scenarios';
import { planExploration } from '@pkgs/exploratory-testing-shared-ts/strategies';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import {
  expectFailedThen,
  expectRegression,
  expectSameReplay,
  loadStory,
  recordFeature,
} from '@pkgs/regression-testing-harness-ts/record-feature';
import { crash } from '@pkgs/room-root-harness-ts/room-actions';
import { ROOM, ROOM_TARGET } from '@pkgs/room-root-harness-ts/system';
import {
  roomLifecycle,
  useRoomWorld,
} from '@pkgs/room-root-harness-ts/testing/steps';

const FEATURE = 'specs/room/match-recovery.feature';
const SOURCE = await Bun.file(
  new URL(`../../../${FEATURE}`, import.meta.url)
).text();
const STORY = 'Returning keeps all time left when the match became unavailable';
const run = loadStory('@pkgs/room-root-harness-ts', FEATURE, SOURCE, STORY);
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

const wrongClock = loadStory(
  '@pkgs/room-root-harness-ts',
  FEATURE,
  SOURCE.replace(
    'Then White has 4 seconds left',
    'Then White has 2 seconds left'
  ),
  STORY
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
