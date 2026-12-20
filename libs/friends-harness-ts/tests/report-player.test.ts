import { expect, test } from 'bun:test';
import {
  blockPerson,
  openPersonFromSearch,
} from '@libs/friends-harness-ts/person-actions';
import {
  harassmentReportStored,
  localRows,
  noLocalReports,
  sharedBlockStored,
} from '@libs/friends-harness-ts/relationship-reads';
import { setupFriendsPair } from '@libs/friends-harness-ts/setup-friends-pair';
import { accountIdOf } from '@libs/harness-ts/identity';
import { openHarness } from './open-friends-harness';

test('reporting a friend from their profile syncs the block and keeps the report on the server', async () => {
  await using s = await openHarness();
  await setupFriendsPair(s);
  const alice = await s.read(accountIdOf, 'alice');
  const bob = await s.read(accountIdOf, 'bob');
  if (!alice || !bob) throw new Error('Expected signed-in friends');
  await s.apply(openPersonFromSearch, 'alice', 'bob');
  await s.apply(blockPerson, 'alice', 'bob', 'harassment');
  expect(await s.until((h) => sharedBlockStored(h, alice, bob))).toBe(true);
  expect(await s.read(harassmentReportStored, 'alice', 'bob')).toBe(true);
  await s.until(async (h) =>
    (await localRows(h, 'bob')).blocks.has(`${alice}>${bob}`)
  );
  expect(await s.read(noLocalReports, 'alice')).toBe(true);
  expect(await s.read(noLocalReports, 'bob')).toBe(true);
}, 30000);
