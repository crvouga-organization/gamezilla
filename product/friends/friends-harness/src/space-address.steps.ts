import {
  openSpaceLink,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { spaceNotFoundShown } from '@product/spaces-harness/spaces-ui-reads';
import { shownSpaceLink } from '@product/spaces-harness/take-space-link';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { remember } from '@product/test-world-harness/spec-world';
import { expectJoinOffered } from './join-offer';
import { recalledText } from './recalled-values';
import { shareSpaceLink } from './spaces.steps';

const SECOND_MS = 1_000;
const NOT_FOUND_WITHIN_MS = 20 * SECOND_MS;

function addressOf(host: Actor): string {
  return `unsharedAddress:${host}`;
}

Given(
  '{actor} has started a space without sharing it',
  async (w, host: Actor) => {
    await w.s.apply(focusActor, host);
    await w.s.apply(startSpace, host);
    const address = await w.s.read(shownSpaceLink, host);
    if (address === null) throw new Error(`${host} is not in a space`);
    remember(w, addressOf(host), address);
  }
);

When(
  "{actor} opens the address of {actor}'s space",
  async (w, person: Actor, host: Actor) => {
    await w.s.apply(openSpaceLink, person, recalledText(w, addressOf(host)));
  }
);

Given(
  "{actor} has opened the address of {actor}'s space and found nothing",
  async (w, person: Actor, host: Actor) => {
    await w.s.apply(openSpaceLink, person, recalledText(w, addressOf(host)));
    await w.s.until((s) => spaceNotFoundShown(s, person), {
      maxMs: NOT_FOUND_WITHIN_MS,
    });
  }
);

Given(
  '{actor} has waited at her space for {int} seconds',
  async (w, host: Actor, seconds: number) => {
    await w.s.apply(focusActor, host);
    await w.s.apply(letTimePass, seconds * SECOND_MS);
  }
);

When('{actor} takes the link to the space', async (w, host: Actor) => {
  await shareSpaceLink(w, host);
});

Then(
  '{actor} is offered to join within {int} seconds',
  async (w, actor: Actor, seconds: number) => {
    await expectJoinOffered(w, actor, seconds * SECOND_MS);
  }
);
