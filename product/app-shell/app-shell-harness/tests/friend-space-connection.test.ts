import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import {
  joinFromPrompt,
  leaveSpace,
  openSpaceLink,
  startSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { spawnActor } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-app-harness';

async function sharedLink(s: OpenHarness) {
  await prefetchDeferred();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  return present(await s.read(readSpaceLink, 'alice'), 'a shared space');
}

async function watchConnection(s: OpenHarness) {
  const { env } = await s.read(({ harness }) => harness.spawnClient('bob'));
  const demand = present(env.serverDemand, 'Bob’s connection demand');
  const changes: boolean[] = [];
  const stop = demand.onLiveSocketChange((open) => changes.push(open));
  return { changes, live: demand.needsLiveSocket, [Symbol.dispose]: stop };
}

test('the account, invitation and joined space hand off one live connection until the host stops', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  const link = await sharedLink(s);
  await s.apply(signInWithGoogle, 'bob');
  await s.advanceTime(5_000);
  using connection = await watchConnection(s);
  expect(connection.live()).toBe(true);

  await s.apply(openSpaceLink, 'bob', link);
  const bob = await s.read(actorUi, 'bob');
  await bob.get(Handles.spaceJoin).expect.visible();
  expect(connection.changes).toEqual([]);
  await s.apply(joinFromPrompt, 'bob');
  await bob.get(Handles.spaceActive).expect.visible();
  expect(connection.changes).toEqual([]);

  await s.apply(stopSpace, 'alice');
  await bob.get(Handles.spaceStopped).expect.visible({ timeoutMs: 15_000 });
  expect(connection.changes).toEqual([false]);
}, 120_000);

test('guest Back releases an invitation, keeps a joined lobby live and releases it after leaving', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  const link = await sharedLink(s);
  await s.apply(spawnActor, 'bob');
  const bob = await s.read(actorUi, 'bob');
  using connection = await watchConnection(s);
  expect(connection.live()).toBe(false);

  await s.apply(openSpaceLink, 'bob', link);
  await bob.get(Handles.spaceJoin).expect.visible();
  await s.advanceTime(5_000);
  await bob.get(Handles.navBack).tap();
  await bob.get(Handles.spacesListReady).expect.visible();
  expect(connection.changes).toEqual([true, false]);

  await s.apply(openSpaceLink, 'bob', link);
  await s.apply(joinFromPrompt, 'bob');
  await bob.get(Handles.spaceBackToSpaces).tap();
  await bob.get(Handles.spacesListReady).expect.visible();
  expect(connection.changes).toEqual([true, false, true]);

  await s.apply(openSpaceLink, 'bob', link);
  await bob.get(Handles.spaceActive).expect.visible();
  await s.apply(leaveSpace, 'bob');
  await bob.get(Handles.navBack).tap();
  await bob.get(Handles.spacesListReady).expect.visible();
  expect(connection.changes).toEqual([true, false, true, false]);
}, 120_000);
