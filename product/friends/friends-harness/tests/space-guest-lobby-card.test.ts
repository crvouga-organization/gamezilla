import { expect, test } from 'bun:test';
import {
  closeSpaceMembers,
  joinViaLink,
  openSpaceMembers,
  returnToLobby,
  startSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import {
  lobbySpaceCardText,
  lobbySpaceCardVisible,
  readSpaceLink,
  readSpacePresenceCount,
} from '@product/spaces-harness/spaces-ui-reads';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { openHarness } from './open-friends-harness';

test('a joined guest can observe their lobby card without the host profile', async () => {
  // regression: space-guest-lobby-card-unobservable
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  const link = await s.read(readSpaceLink, 'alice');
  if (link === null) throw new Error('Alice did not start a space');
  await s.apply(joinViaLink, 'bob', link);
  await s.apply(openSpaceMembers, 'alice');
  await s.until((h) => readSpacePresenceCount(h, 'alice'), {
    pred: (count) => count === 2,
  });
  await s.apply(closeSpaceMembers, 'alice');
  await s.apply(partition, 'alice');
  await s.advanceTime(1_000);
  await s.apply(returnToLobby, 'bob');
  expect(await s.read(lobbySpaceCardVisible, 'bob', link)).toBe(true);
  const { env } = await s.read(({ harness }) => harness.spawnClient('bob'));
  expect(env.serverDemand?.needsLiveSocket()).toBe(true);

  await s.apply(restoreActorConnection, 'alice');
  await s.apply(stopSpace, 'alice');
  await s.until((h) => lobbySpaceCardVisible(h, 'bob', link), {
    pred: (listed) => !listed,
  });
  expect(await s.read(lobbySpaceCardVisible, 'bob', link)).toBe(false);
  expect(await s.read(lobbySpaceCardText, 'bob', link)).toBeNull();
  expect(env.serverDemand?.needsLiveSocket()).toBe(false);
}, 60_000);
