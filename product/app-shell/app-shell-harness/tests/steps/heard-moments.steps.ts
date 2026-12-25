import { expect } from 'bun:test';
import {
  type HeardCue,
  heardCue,
  timesHeard,
} from '@product/app-shell-harness/heard-moments';
import {
  joinViaLink,
  leaveSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { cutConnection } from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { recall, remember } from '@product/test-world-harness/spec-world';

const SECOND_MS = 1_000;
const HEARD_WITHIN_MS = 15 * SECOND_MS;
const SILENCE_CONFIRMED_AFTER_MS = 10 * SECOND_MS;
const SPACE_LINK = 'heardMomentsSpaceLink';

async function hearsWithin(
  w: HarnessWorld,
  actor: Actor,
  cue: HeardCue
): Promise<void> {
  await w.s.until((harness) => heardCue(harness, actor, cue), {
    pred: (heard) => heard,
    maxMs: HEARD_WITHIN_MS,
  });
}

async function staysUnheard(
  w: HarnessWorld,
  actor: Actor,
  cue: HeardCue
): Promise<void> {
  await w.s.advanceTime(SILENCE_CONFIRMED_AFTER_MS);
  expect(await w.s.read(heardCue, actor, cue)).toBe(false);
}

async function hostASpace(w: HarnessWorld, host: Actor): Promise<void> {
  await w.s.apply(focusActor, host);
  await w.s.apply(startSpace, host);
  const link = await w.s.read(readSpaceLink, host);
  if (link === null) throw new Error(`${host} is not in a space`);
  remember(w, SPACE_LINK, link);
}

async function joinTheSpace(w: HarnessWorld, actor: Actor): Promise<void> {
  const link = recall(w, SPACE_LINK);
  if (typeof link !== 'string') throw new Error('No space link was shared');
  await w.s.apply(joinViaLink, actor, link);
}

Given('{actor} is hosting a space', async (w, host: Actor) => {
  await hostASpace(w, host);
});

Given('{actor} has joined the space from the link', async (w, actor: Actor) => {
  await joinTheSpace(w, actor);
});

When('{actor} joins the space from the link', async (w, actor: Actor) => {
  await joinTheSpace(w, actor);
});

When('{actor} leaves the space', async (w, actor: Actor) => {
  await w.s.apply(leaveSpace, actor);
});

Given(
  '{actor} has been offline for {int} seconds',
  async (w, actor: Actor, seconds: number) => {
    await cutConnection(w, actor);
    await w.s.apply(letTimePass, seconds * SECOND_MS);
  }
);

Then('{actor} hears a new notification arrive', async (w, actor: Actor) => {
  await hearsWithin(w, actor, 'notification');
});

Then(
  '{actor} has heard a new notification arrive once',
  async (w, actor: Actor) => {
    await hearsWithin(w, actor, 'notification');
    await w.s.advanceTime(SILENCE_CONFIRMED_AFTER_MS);
    expect(await w.s.read(timesHeard, actor, 'notification')).toBe(1);
  }
);

Then(
  '{actor} does not hear a new notification arrive',
  async (w, actor: Actor) => {
    await staysUnheard(w, actor, 'notification');
  }
);

Then(
  '{actor} does not hear the connection is missing',
  async (w, actor: Actor) => {
    await staysUnheard(w, actor, 'connection-lost');
  }
);

Then(
  '{actor} does not hear the connection is back',
  async (w, actor: Actor) => {
    await staysUnheard(w, actor, 'connection-restored');
  }
);

Then('{actor} hears someone join the space', async (w, actor: Actor) => {
  await hearsWithin(w, actor, 'space-person-joined');
});

Then(
  '{actor} does not hear someone join the space',
  async (w, actor: Actor) => {
    await staysUnheard(w, actor, 'space-person-joined');
  }
);

Then('{actor} hears someone leave the space', async (w, actor: Actor) => {
  await hearsWithin(w, actor, 'space-person-left');
});
