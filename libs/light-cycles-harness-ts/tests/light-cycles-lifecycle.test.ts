import { expect, test } from 'bun:test';
import { FixedStepSimulation } from '@libs/game-simulation-shared-ts/simulation-engine';
import {
  LIGHT_CYCLES_LIFECYCLE_TARGET,
  playRoomLifecycle,
} from '@libs/light-cycles-harness-ts/light-cycles-lifecycle-system';
import { withTickSubscriptionLedger } from '@libs/light-cycles-harness-ts/light-cycles-resource-probes';

function dummySimulation(): FixedStepSimulation<number, number> {
  return new FixedStepSimulation(0, (state) => state + 1, {
    tickRate: 30,
    snapshotRate: 10,
    maxCatchUpTicks: 5,
    maxInputLeadTicks: 5,
    maxQueuedInputs: 16,
    seed: 'probe-isolation',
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

test('tick subscriptions from unrelated simulations do not pollute room lifecycle resource counts', async () => {
  const scoped = { active: 0 };
  const unsubscribeScoped = withTickSubscriptionLedger(scoped, () =>
    dummySimulation().subscribeTicks(() => {})
  );
  expect(scoped.active).toBe(1);

  dummySimulation().subscribeTicks(() => {});
  dummySimulation().subscribeTicks(() => {});
  expect(scoped.active).toBe(1);

  await using run = await LIGHT_CYCLES_LIFECYCLE_TARGET.open({
    seed: 27,
    fidelity: 'in-process',
    input: null,
    network: null,
    decisions: null,
  });
  await run.apply(playRoomLifecycle, 'quad-shared', 0);
  await run.apply(playRoomLifecycle, 'duel-practice', 1);

  unsubscribeScoped();
  expect(scoped.active).toBe(0);
}, 60_000);
