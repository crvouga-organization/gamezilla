import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import {
  joinFromPrompt,
  openSpaceLink,
  startSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import { openHarness } from './open-app-harness';

test('a friend’s link stays live through joining and releases demand when the host stops the space', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await prefetchDeferred();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'a shared space');
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(backToTabs, 'bob');
  const { env } = await s.read(({ harness }) => harness.spawnClient('bob'));
  const demand = present(env.serverDemand, 'Bob’s connection demand');
  await s.until(() => !demand.needsLiveSocket(), {
    maxMs: 30_000,
    stepMs: 1_000,
  });

  const changes: boolean[] = [];
  const stop = demand.onLiveSocketChange((open) => changes.push(open));
  try {
    await s.apply(openSpaceLink, 'bob', link);
    const bob = await s.read(actorUi, 'bob');
    await bob.get(Handles.spaceJoin).expect.visible();
    expect(changes).toEqual([true]);
    await s.apply(joinFromPrompt, 'bob');
    await bob.get(Handles.spaceActive).expect.visible();
    expect(changes).toEqual([true]);

    await s.apply(stopSpace, 'alice');
    await bob.get(Handles.spaceStopped).expect.visible({ timeoutMs: 15_000 });
    expect(changes).toEqual([true, false]);
  } finally {
    stop();
  }
}, 120_000);
