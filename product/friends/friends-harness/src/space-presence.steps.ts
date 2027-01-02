import { expect } from 'bun:test';
import {
  nameEveryoneSeesOf,
  profileIdOf,
} from '@product/profile-harness/identity-reads';
import {
  APP_TABS,
  closeSpaceMembers,
  openAppTab,
  openSpaceLink,
  openSpaceMembers,
} from '@product/spaces-harness/space-actions';
import { presenceShown } from '@product/spaces-harness/space-presence-reads';
import { spaceScreenOf } from '@product/spaces-harness/space-screen-read';
import { liveSpacePillShown } from '@product/spaces-harness/space-ui';
import {
  readSpacePresenceCount,
  spaceMemberName,
} from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { rememberedSpaceLink } from './spaces.steps';

Given("{actor} is viewing the space's presence", async (w, actor: Actor) => {
  await w.s.apply(openSpaceMembers, actor);
});

When("{actor} views the space's presence", async (w, actor: Actor) => {
  if ((await w.s.read(spaceScreenOf, actor)) === 'elsewhere')
    await w.s.apply(openSpaceLink, actor, rememberedSpaceLink(w));
  await w.s.apply(openSpaceMembers, actor);
});

When("{actor} stops viewing the space's presence", async (w, actor: Actor) => {
  await w.s.apply(closeSpaceMembers, actor);
});

Then(
  "{actor} sees {int} people/person in the space's presence",
  async (w, actor: Actor, count: number) => {
    await w.s.until((s) => readSpacePresenceCount(s, actor), {
      pred: (actual) => actual === count,
      maxMs: 20_000,
    });
  }
);

Then(
  "{actor} sees {actor} in the space's presence within {int} seconds",
  async (w, actor: Actor, person: Actor, seconds: number) => {
    const member = await w.s.read(profileIdOf, person);
    const name = await w.s.read(nameEveryoneSeesOf, person);
    if (member === null || name === null)
      throw new Error(`${person} has no profile to identify`);
    await w.s.apply(focusActor, actor);
    await w.s.until((s) => spaceMemberName(s, actor, member), {
      pred: (shown) => shown === name,
      maxMs: seconds * 1_000,
    });
  }
);

Then(
  '{actor} reads that {actor} joined the space and not that he/she is back',
  async (w, actor: Actor, person: Actor) => {
    const name = await w.s.read(nameEveryoneSeesOf, person);
    if (name === null) throw new Error(`${person} has no profile to identify`);
    await w.s.apply(focusActor, actor);
    await w.s.apply(openSpaceMembers, actor);
    const ui = await w.s.read(actorUi, actor);
    await ui.get(Handles.spaceActivityButton).tap();
    const list = ui.get(Handles.spaceActivityList);
    await list.expect.text(`${name} joined`, { exact: false });
    expect(await list.text()).not.toContain(`${name} is back`);
    expect(await list.text()).not.toContain(`${name} stepped away`);
  }
);

Then("{actor} no longer sees the space's presence", async (w, actor: Actor) => {
  expect(await w.s.read(presenceShown, actor)).toBe(false);
});

Then('{actor} is back in the lobby', async (w, actor: Actor) => {
  expect(await w.s.read(spaceScreenOf, actor)).toBe('lobby');
});

Then('{actor} sees they have left the space', async (w, actor: Actor) => {
  expect(await w.s.read(spaceScreenOf, actor)).toBe('left');
});

Then(
  '{actor} is offered the way back to the space on every tab',
  async (w, actor: Actor) => {
    for (const tab of APP_TABS) {
      await w.s.apply(openAppTab, actor, tab);
      await w.s.until((s) => liveSpacePillShown(s, actor), {
        maxMs: 10_000,
      });
    }
  }
);
