import { expect, test } from 'bun:test';
import { openFriendsList } from '@libs/friends-harness-ts/friends-actions';
import { friendLiveBadgeVisible } from '@libs/friends-harness-ts/friends-ui-reads';
import { setupFriendsPair } from '@libs/friends-harness-ts/setup-friends-pair';
import { partition, restoreActorConnection } from '@libs/harness-ts/actions';
import { signedInAccountOf } from '@libs/harness-ts/identity';
import {
  openSpacesTab,
  startSpace,
} from '@libs/spaces-harness-ts/space-actions';
import {
  lobbySpaceCardVisible,
  readSpaceLink,
} from '@libs/spaces-harness-ts/spaces-ui-reads';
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
