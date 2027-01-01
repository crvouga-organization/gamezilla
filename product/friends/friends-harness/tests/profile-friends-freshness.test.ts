import { expect, test } from 'bun:test';
import { unblockFriend } from '@product/friends-harness/friends-actions';
import {
  blockPerson,
  openPersonFromSearch,
} from '@product/friends-harness/person-actions';
import {
  localRows,
  sharedBlockStored,
} from '@product/friends-harness/relationship-reads';
import { setupFriendsPair } from '@product/friends-harness/setup-friends-pair';
import { Handles } from '@product/test-ids-shared/handles';
import {
  closeApp,
  leaveApp,
  partition,
  restoreActorConnection,
  returnToApp,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  backToTabs,
  openSettings,
  openTab,
} from '@product/test-world-harness/shell-actions';
import { openHarness } from './open-friends-harness';

async function bobOnProfile(s: OpenHarness) {
  const ui = await s.read(actorUi, 'bob');
  const count = ui.get(Handles.profileFriendsCount);
  await count.expect.visible();
  const { env } = await s.read(({ harness }) => harness.spawnClient('bob'));
  if (!env.serverDemand) throw new Error('Missing device connection demand');
  return { count, demand: env.serverDemand };
}

test('a guest and a member without relationships keep Profile disconnected', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(openTab, 'bob', Handles.tabProfile);
  const guest = await bobOnProfile(s);
  expect(guest.demand.needsLiveSocket()).toBe(false);
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(openTab, 'bob', Handles.tabProfile);
  const member = await bobOnProfile(s);
  await member.count.expect.text('0');
  expect(member.demand.needsLiveSocket()).toBe(false);
}, 60_000);

test('Profile releases friend updates when covered, backgrounded, idle or closed', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await setupFriendsPair(s);
  const { count, demand } = await bobOnProfile(s);
  await count.expect.text('1');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(openSettings, 'bob');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(backToTabs, 'bob');
  expect(demand.needsLiveSocket()).toBe(true);
  const changes: boolean[] = [];
  const stop = demand.onLiveSocketChange((live) => changes.push(live));
  await s.advanceTime(60_000);
  stop();
  expect(changes).toEqual([false]);
  await s.apply(leaveApp, 'bob');
  await s.apply(returnToApp, 'bob');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(leaveApp, 'bob');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(returnToApp, 'bob');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(closeApp, 'bob');
  expect(demand.needsLiveSocket()).toBe(false);
}, 60_000);

test('Profile keeps its last count offline and catches a block and a later unblock on reconnect', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await setupFriendsPair(s);
  const { count, demand } = await bobOnProfile(s);
  const alice = await s.read(accountIdOf, 'alice');
  const bob = await s.read(accountIdOf, 'bob');
  if (!alice || !bob) throw new Error('Expected signed-in friends');
  const block = `${alice}>${bob}`;
  await count.expect.text('1');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(partition, 'bob');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(openPersonFromSearch, 'alice', 'bob');
  await s.apply(blockPerson, 'alice', 'bob');
  await s.until((h) => sharedBlockStored(h, alice, bob));
  await count.expect.text('1');
  await s.apply(restoreActorConnection, 'bob');
  await s.until(async (h) => (await localRows(h, 'bob')).blocks.has(block));
  await count.expect.text('0');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(partition, 'bob');
  await s.apply(unblockFriend, 'alice', 'bob');
  await s.until(async (h) => !(await sharedBlockStored(h, alice, bob)));
  expect((await s.read(localRows, 'bob')).blocks.has(block)).toBe(true);
  await s.apply(restoreActorConnection, 'bob');
  await s.until(async (h) => !(await localRows(h, 'bob')).blocks.has(block));
  await count.expect.text('0');
  expect(demand.needsLiveSocket()).toBe(false);
}, 60_000);
