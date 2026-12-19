import { expect, test } from 'bun:test';
import {
  blockPerson,
  openPersonFromSearch,
} from '@libs/friends-harness-ts/person-actions';
import { sharedBlockStored } from '@libs/friends-harness-ts/relationship-reads';
import { setupFriendsPair } from '@libs/friends-harness-ts/setup-friends-pair';
import { accountIdOf } from '@libs/harness-ts/identity';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { openHarness } from './open-friends-harness';

test('reporting a friend from their profile saves the chosen reason and blocks them', async () => {
  await using s = await openHarness();
  await setupFriendsPair(s);
  const alice = await s.read(accountIdOf, 'alice');
  const bob = await s.read(accountIdOf, 'bob');
  if (!alice || !bob) throw new Error('Expected signed-in friends');
  await s.apply(openPersonFromSearch, 'alice', 'bob');
  await s.apply(blockPerson, 'alice', 'bob', 'harassment');
  expect(await s.until((h) => sharedBlockStored(h, alice, bob))).toBe(true);
  expect(
    await s.read((h) =>
      h.harness.serverSql.sqlClient.query(
        sql<{
          reason: string;
        }>`SELECT reason FROM friends_reports WHERE reporter_id = ${alice} AND subject_id = ${bob}`
      )
    )
  ).toEqual([{ reason: 'harassment' }]);
}, 30000);
