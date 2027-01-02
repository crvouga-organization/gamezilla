import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { befriendInCommon } from '@product/app-shell-harness/friend-in-common';
import { turnSpaceDiscovery } from '@product/spaces-harness/space-actions';
import {
  readSpaceLink,
  spaceDiscoverable,
} from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { letTimePass } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  returnToTabs,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const SECOND_MS = 1_000;

const exploreAs = scenarioAction({
  name: 'explore',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.tabSearch).tap();
    await ui.get(Handles.searchInput).expect.visible();
    await s.session.waitForIdle();
  },
});

async function bothSignIn(w: HarnessWorld, a: Actor, b: Actor): Promise<void> {
  await w.s.apply(signInWithGoogle, a);
  await w.s.apply(signInWithGoogle, b);
}

Given(
  '{actor} and {actor} have a friend in common',
  async (w, host: Actor, other: Actor) => {
    await bothSignIn(w, host, other);
    await w.s.read(befriendInCommon, host, other);
  }
);

Given(
  '{actor} and {actor} have signed in without knowing each other',
  bothSignIn
);

When('{actor} explores', async (w, actor: Actor) => {
  await w.s.apply(returnToTabs, actor);
  await w.s.apply(exploreAs, actor);
});

Then(
  "{actor} is shown {actor}'s space to join within {int} seconds",
  async (w, actor: Actor, host: Actor, seconds: number) => {
    const link = present(await w.s.read(readSpaceLink, host), 'space link');
    await w.s.until((surf) => spaceDiscoverable(surf, actor, link), {
      maxMs: seconds * SECOND_MS,
    });
  }
);

Then(
  "{actor} is not shown {actor}'s space to join",
  async (w, actor: Actor, host: Actor) => {
    const link = present(await w.s.read(readSpaceLink, host), 'space link');
    await w.s.apply(letTimePass, 5 * SECOND_MS);
    expect(await w.s.read(spaceDiscoverable, actor, link)).toBe(false);
  }
);

When('{actor} shows the space in Explore', async (w, actor: Actor) => {
  await w.s.apply(turnSpaceDiscovery, actor);
});

Given('{actor} has shown the space in Explore', async (w, actor: Actor) => {
  await w.s.apply(turnSpaceDiscovery, actor);
});

When('{actor} stops showing the space in Explore', async (w, actor: Actor) => {
  await w.s.apply(turnSpaceDiscovery, actor);
});
