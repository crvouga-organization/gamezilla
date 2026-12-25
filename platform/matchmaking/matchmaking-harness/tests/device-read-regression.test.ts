import { expect, test } from 'bun:test';
import { deviceView } from '@platform/matchmaking-harness/devices';
import {
  connection,
  wait,
} from '@platform/matchmaking-harness/matchmaking-actions';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@platform/matchmaking-harness/system';

test('Alice begins after all eight connected devices open their current views', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('eight-device-reads', { servers: 3 })
  );
  for (const person of ['alice', 'bob', 'carol', 'dave']) {
    for (const place of ['phone', 'computer'])
      await s.apply(connection, { person, place, connected: true });
  }
  await s.apply(wait, {
    person: 'alice',
    place: 'phone',
    rating: 1000,
    range: 200,
    groupSize: 4,
  });
  const phone = await s.read(deviceView, { person: 'alice', place: 'phone' });
  const computer = await s.read(deviceView, {
    person: 'alice',
    place: 'computer',
  });
  expect(phone?.result?.status).toBe('waiting');
  expect(computer).toEqual(phone);
});
