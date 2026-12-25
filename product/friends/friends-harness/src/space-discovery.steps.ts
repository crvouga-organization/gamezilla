import { expect } from 'bun:test';
import {
  lookForSpaces,
  turnSpaceDiscovery,
} from '@product/spaces-harness/space-actions';
import { spaceDiscoverable } from '@product/spaces-harness/spaces-ui-reads';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { spaceLinkForHost } from './spaces.steps';

const SECOND_MS = 1_000;

When('{actor} looks for spaces to discover', async (w, actor: Actor) => {
  await w.s.apply(lookForSpaces, actor);
});

Then(
  "{actor} is shown {actor}'s space to discover within {int} seconds",
  async (w, actor: Actor, host: Actor, seconds: number) => {
    const link = await spaceLinkForHost(w, host);
    await w.s.until((surf) => spaceDiscoverable(surf, actor, link), {
      maxMs: seconds * SECOND_MS,
    });
  }
);

Then(
  "{actor} is not shown {actor}'s space to discover",
  async (w, actor: Actor, host: Actor) => {
    const link = await spaceLinkForHost(w, host);
    await w.s.apply(letTimePass, 5 * SECOND_MS);
    expect(await w.s.read(spaceDiscoverable, actor, link)).toBe(false);
  }
);

When('{actor} lets anyone find the space', async (w, actor: Actor) => {
  await w.s.apply(turnSpaceDiscovery, actor);
});

Given('{actor} has let anyone find the space', async (w, actor: Actor) => {
  await w.s.apply(turnSpaceDiscovery, actor);
});

When('{actor} stops letting anyone find the space', async (w, actor: Actor) => {
  await w.s.apply(turnSpaceDiscovery, actor);
});
