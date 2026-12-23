import { expect, test } from 'bun:test';
import { FixedStepSimulation } from '@libs/game-simulation-shared-ts/simulation-engine';
import {
  LIGHT_CYCLES_LIFECYCLE_TARGET,
  playRoomLifecycle,
} from '@libs/light-cycles-harness-ts/light-cycles-lifecycle-system';
import {
  type SubscriptionLedger,
  withTickSubscriptionScope,
} from '@libs/light-cycles-harness-ts/light-cycles-resource-probes';

function dummySimulation(seed: string): FixedStepSimulation<number, number> {
  return new FixedStepSimulation(0, (state) => state, {
    tickRate: 60,
    maxCatchUpTicks: 5,
    maxInputLeadTicks: 10,
    maxQueuedInputs: 16,
    seed,
  });
}

test('rooms created, played to the end, rematched and disposed leave no timers, subscriptions or sends behind', async () => {
  await using run = await LIGHT_CYCLES_LIFECYCLE_TARGET.open({
    seed: 11,
    fidelity: 'in-process',
    input: null,
    network: null,
    decisions: null,
  });
  for (let room = 0; room < 3; room++) {
    await run.apply(playRoomLifecycle, 'duel-practice', 3);
    await run.apply(playRoomLifecycle, 'quad-shared', 3);
  }
  const records = await run.read(({ records }) => records);
  expect(records.map((record) => record.mode)).toEqual([
    'duel-practice',
    'quad-shared',
    'duel-practice',
    'quad-shared',
    'duel-practice',
    'quad-shared',
  ]);
  expect(records.map((record) => record.games.length)).toEqual([
    3, 3, 3, 3, 3, 3,
  ]);
}, 60_000);

test('tick subscription counting is scoped per room and ignores unrelated simulations', async () => {
  const first: SubscriptionLedger = { active: 0 };
  const second: SubscriptionLedger = { active: 0 };

  const foreign = dummySimulation('foreign');
  const unsubscribeFirst = withTickSubscriptionScope(first, () => {
    const engine = dummySimulation('first');
    const unsubscribe = engine.subscribeTicks(() => {});
    expect(first.active).toBe(1);
    return unsubscribe;
  });

  foreign.subscribeTicks(() => {});
  expect(first.active).toBe(1);
  expect(second.active).toBe(0);

  await Promise.all([
    withTickSubscriptionScope(first, async () => {
      await Promise.resolve();
      const unsubscribe = dummySimulation('first-async').subscribeTicks(
        () => {}
      );
      expect(first.active).toBe(2);
      expect(second.active).toBe(1);
      unsubscribe();
      unsubscribe();
      expect(first.active).toBe(1);
      expect(second.active).toBe(1);
    }),
    withTickSubscriptionScope(second, async () => {
      const unsubscribe = dummySimulation('second-async').subscribeTicks(
        () => {}
      );
      await Promise.resolve();
      expect(second.active).toBe(1);
      expect(first.active).toBe(1);
      unsubscribe();
      expect(second.active).toBe(0);
      expect(first.active).toBe(1);
    }),
  ]);

  unsubscribeFirst();
  expect(first.active).toBe(0);
});

test('unrelated FixedStepSimulation tick subscriptions do not pollute room-lifecycle checks', async () => {
  {
    await using warm = await LIGHT_CYCLES_LIFECYCLE_TARGET.open({
      seed: 27,
      fidelity: 'in-process',
      input: null,
      network: null,
      decisions: null,
    });
    await warm.apply(playRoomLifecycle, 'quad-shared', 0);
  }

  dummySimulation('outside-target-1').subscribeTicks(() => {});
  dummySimulation('outside-target-2').subscribeTicks(() => {});

  {
    await using run = await LIGHT_CYCLES_LIFECYCLE_TARGET.open({
      seed: 27,
      fidelity: 'in-process',
      input: null,
      network: null,
      decisions: null,
    });
    await run.apply(playRoomLifecycle, 'quad-shared', 0);
    await run.apply(playRoomLifecycle, 'duel-practice', 1);
    const records = await run.read(({ records }) => records);
    expect(records.map((record) => record.after?.tickSubscriptions)).toEqual([
      0, 0,
    ]);
  }
}, 60_000);
