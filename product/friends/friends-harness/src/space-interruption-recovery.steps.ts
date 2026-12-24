import {
  joinViaLink,
  leaveSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import {
  ownSpaceFixtureLink,
  ownSpaceShown,
  prepareOwnSpace,
} from '@product/spaces-harness/space-own-continuity';
import { restoreActorConnection } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { cutConnection } from '@product/test-world-harness/platform';
import { remember } from '@product/test-world-harness/spec-world';
import { recalledText } from './recalled-values';
import { rememberedSpaceLink } from './spaces.steps';

Given(
  '{actor} has stopped the space while {actor} and {actor} were offline',
  async (w, host: Actor, a: Actor, b: Actor) => {
    await cutConnection(w, a);
    await cutConnection(w, b);
    await w.s.apply(stopSpace, host);
  }
);

Given('{actor} has a space of their own', async (w, actor: Actor) => {
  await w.s.apply(prepareOwnSpace, actor, rememberedSpaceLink(w));
  const link = await w.s.read(ownSpaceFixtureLink, actor);
  remember(w, `continuityOwnSpace:${actor}`, link);
});

Then('{actor} is back in the space he hosts', async (w, actor: Actor) => {
  const link = recalledText(w, `continuityOwnSpace:${actor}`);
  await w.s.until((s) => ownSpaceShown(s, actor, link), {
    pred: Boolean,
  });
});

Given('{actor} has left the space while offline', async (w, actor: Actor) => {
  await w.s.apply(joinViaLink, actor, rememberedSpaceLink(w));
  await cutConnection(w, actor);
  await w.s.apply(leaveSpace, actor);
});

Given(
  '{actor} has left the space while {actor} and {actor} were offline',
  async (w, person: Actor, a: Actor, b: Actor) => {
    await cutConnection(w, a);
    await cutConnection(w, b);
    await w.s.apply(leaveSpace, person);
  }
);

Given('{actor} has come back online before Bob', async (w, first: Actor) => {
  await w.s.apply(restoreActorConnection, first);
});

When('{actor} comes back online', async (w, actor: Actor) => {
  await w.s.apply(restoreActorConnection, actor);
});
