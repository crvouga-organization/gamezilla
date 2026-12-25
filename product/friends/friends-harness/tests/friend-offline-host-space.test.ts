import { expect, test } from 'bun:test';
import { openFriendsList } from '@product/friends-harness/friends-actions';
import { friendLiveBadgeVisible } from '@product/friends-harness/friends-ui-reads';
import { setupFriendsPair } from '@product/friends-harness/setup-friends-pair';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import {
  lobbySpaceCardVisible,
  readSpaceLink,
} from '@product/spaces-harness/spaces-ui-reads';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { openHarness } from './open-friends-harness';

test('a friend space stops being advertised when its host goes offline and returns when they reconnect', async () => {
  await using s = await openHarness();
  await setupFriendsPair(s, 'alice', 'bob');
  const aliceId = await s.read(signedInAccountOf, 'alice');
  if (aliceId === null) throw new Error('Alice is not signed in');

  await s.apply(startSpace, 'alice');
  const link = await s.read(readSpaceLink, 'alice');
  if (link === null) throw new Error('Alice did not start a space');

  await s.apply(openFriendsList, 'bob');
  await s.until((h) => friendLiveBadgeVisible(h, 'bob', aliceId), {
    maxMs: 15_000,
  });

  await s.apply(partition, 'alice');
  await s.until((h) => friendLiveBadgeVisible(h, 'bob', aliceId), {
    pred: (visible) => !visible,
    maxMs: 15_000,
  });

  await s.apply(openSpacesTab, 'bob');
  expect(await s.read(lobbySpaceCardVisible, 'bob', link)).toBe(false);

  await s.apply(restoreActorConnection, 'alice');
  await s.apply(openFriendsList, 'bob');
  await s.until((h) => friendLiveBadgeVisible(h, 'bob', aliceId), {
    maxMs: 15_000,
  });
}, 60_000);
