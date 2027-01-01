import { expect } from 'bun:test';
import {
  nameEveryoneSeesOf,
  profileIdOf,
} from '@product/profile-harness/identity-reads';
import {
  openSpaceLink,
  openSpaceMembers,
} from '@product/spaces-harness/space-actions';
import {
  closeSpaceShare,
  removePersonFromSpace,
} from '@product/spaces-harness/space-removal-actions';
import {
  removalShown,
  removePersonOffered,
} from '@product/spaces-harness/space-removal-reads';
import { spaceScreenOf } from '@product/spaces-harness/space-screen-read';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { rememberedSpaceLink } from './spaces.steps';

When(
  '{actor} removes {actor} from the space',
  async (w, host: Actor, person: Actor) => {
    const id = await w.s.read(profileIdOf, person);
    if (id === null) throw new Error(`${person} has no profile`);
    if ((await w.s.read(spaceScreenOf, host)) === 'elsewhere')
      await w.s.apply(openSpaceLink, host, rememberedSpaceLink(w));
    await w.s.apply(removePersonFromSpace, host, id);
  }
);

Given(
  '{actor} has removed {actor} from the space',
  async (w, host: Actor, person: Actor) => {
    const id = await w.s.read(profileIdOf, person);
    if (id === null) throw new Error(`${person} has no profile`);
    if ((await w.s.read(spaceScreenOf, host)) === 'elsewhere')
      await w.s.apply(openSpaceLink, host, rememberedSpaceLink(w));
    await w.s.apply(removePersonFromSpace, host, id);
    await w.s.apply(closeSpaceShare, host);
  }
);

Then(
  '{actor} sees that {actor} has been removed from the space',
  async (w, host: Actor, person: Actor) => {
    const name = await w.s.read(nameEveryoneSeesOf, person);
    if (name === null) throw new Error(`${person} has no displayed name`);
    await w.s.until((s) => removalShown(s, host, name), { maxMs: 20_000 });
  }
);

Then(
  '{actor} cannot remove themselves from the space because leaving stops their space',
  async (w, host: Actor) => {
    const id = await w.s.read(profileIdOf, host);
    if (id === null) throw new Error(`${host} has no profile`);
    await w.s.apply(openSpaceMembers, host);
    expect(await w.s.read(removePersonOffered, host, id)).toBe(false);
  }
);

Then(
  '{actor} cannot remove {actor} from the space because only the host can remove a person',
  async (w, actor: Actor, person: Actor) => {
    const id = await w.s.read(profileIdOf, person);
    if (id === null) throw new Error(`${person} has no profile`);
    await w.s.apply(openSpaceMembers, actor);
    expect(await w.s.read(removePersonOffered, actor, id)).toBe(false);
  }
);
