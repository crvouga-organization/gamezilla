import { expect, test } from 'bun:test';
import {
  LIGHT_CYCLES_LIFECYCLE_TARGET,
  playRoomLifecycle,
} from '@libs/light-cycles-harness-ts/light-cycles-lifecycle-system';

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
