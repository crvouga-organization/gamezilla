import { expect } from 'bun:test';
import { putOtherDeviceInSpace } from '@product/friends-harness/space-idle.steps';
import { rememberedSpaceGuests } from '@product/friends-harness/spaces.steps';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import {
  attemptGoBackToGameChoice,
  attemptPickGame,
  goBackToGameChoiceOffered,
  hostChoosesGameShown,
  hostLeadsShown,
  pickGameOffered,
  readSpaceView,
  type SpaceView,
} from '@product/game-session-harness/space-game-choice';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { useThisDevice } from '@product/spaces-harness/space-device-control-ui';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { partition } from '@product/test-world-harness/actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { gameOf } from './game-world';

const SECOND_MS = 1000;
const FOLLOW_MS = 15 * SECOND_MS;

async function untilView(
  w: HarnessWorld,
  actor: string,
  view: SpaceView,
  maxMs: number
): Promise<void> {
  await w.s.apply(focusActor, actor);
  expect(
    await w.s.until((s) => readSpaceView(s, actor, gameOf(w).shared.id), {
      maxMs,
      pred: (shown) => shown === view,
    })
  ).toBe(view);
}

async function hostWithGuest(
  w: HarnessWorld,
  host: Actor,
  guest: Actor
): Promise<void> {
  await w.s.apply(signInWithGoogle, host);
  await w.s.apply(focusActor, host);
  await w.s.apply(startSpace, host);
  const link = await w.s.read(readSpaceLink, host);
  if (link === null) throw new Error(`${host} has no space link`);
  await w.s.apply(joinViaLink, guest, link);
}

async function picked(
  w: HarnessWorld,
  device: string,
  followers: readonly string[]
): Promise<void> {
  await w.s.apply(focusActor, device);
  await w.s.apply(openSpaceMode, device, 'vs-human', gameOf(w).shared.id);
  for (const actor of followers) await untilView(w, actor, 'game', FOLLOW_MS);
}

When('{actor} picks the game for the space', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.apply(attemptPickGame, actor, gameOf(w).shared.id);
});
When(
  '{actor} picks the game for the space on her phone',
  async (w, actor: Actor) => {
    await w.s.apply(focusActor, actor);
    await w.s.apply(attemptPickGame, actor, gameOf(w).shared.id);
  }
);
When(
  '{actor} picks the game for the space on her other device',
  async (w, actor: Actor) => {
    const device = otherDevice(actor);
    await w.s.apply(focusActor, device);
    await w.s.apply(attemptPickGame, device, gameOf(w).shared.id);
  }
);
When(
  "{actor} goes back from the game's choices to the game choice",
  async (w, actor: Actor) => {
    await w.s.apply(focusActor, actor);
    await w.s.apply(attemptGoBackToGameChoice, actor, gameOf(w).shared.id);
  }
);
When(
  "{actor} goes back from the game's choices to the game choice on her phone",
  async (w, actor: Actor) => {
    await w.s.apply(attemptGoBackToGameChoice, actor, gameOf(w).shared.id);
  }
);

When("{actor} tries to leave the host's choice", async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.apply(attemptGoBackToGameChoice, actor, gameOf(w).shared.id);
});

Given('{actor} has picked the game for the space', async (w, host: Actor) =>
  picked(w, host, [host, ...rememberedSpaceGuests(w)])
);
Given(
  '{actor} has picked the game for the space from her other device',
  async (w, host: Actor) => {
    await putOtherDeviceInSpace(w, host);
    await w.s.apply(useThisDevice, otherDevice(host));
    await picked(w, otherDevice(host), [host, ...rememberedSpaceGuests(w)]);
  }
);
Given(
  "{actor}'s other device has picked the game for the space {actor} joined",
  async (w, host: Actor, guest: Actor) => {
    await hostWithGuest(w, host, guest);
    await putOtherDeviceInSpace(w, host);
    await w.s.apply(useThisDevice, otherDevice(host));
    await picked(w, otherDevice(host), []);
  }
);
Given(
  '{actor} has picked the game for the space {actor} joined and her phone is offline',
  async (w, host: Actor, guest: Actor) => {
    await hostWithGuest(w, host, guest);
    await picked(w, host, [guest]);
    await w.s.apply(partition, host);
    await w.s.advanceTime(SECOND_MS);
  }
);

Then(
  "{actor} is shown the host's choice within {int} seconds",
  async (w, actor: Actor, seconds: number) =>
    untilView(w, actor, 'game', seconds * SECOND_MS)
);
Then(
  "{actor}'s phone is shown the host's choice within {int} seconds",
  async (w, actor: Actor, seconds: number) =>
    untilView(w, actor, 'game', seconds * SECOND_MS)
);
Then(
  "{actor}'s phone and her other device are shown the host's choice within {int} seconds",
  async (w, actor: Actor, seconds: number) => {
    await untilView(w, actor, 'game', seconds * SECOND_MS);
    await untilView(w, otherDevice(actor), 'game', seconds * SECOND_MS);
  }
);
Then("{actor} sees the space's game choice", async (w, actor: Actor) =>
  untilView(w, actor, 'choice', FOLLOW_MS)
);
Then(
  "{actor}'s phone and her other device see the space's game choice",
  async (w, actor: Actor) => {
    await untilView(w, actor, 'choice', FOLLOW_MS);
    await untilView(w, otherDevice(actor), 'choice', FOLLOW_MS);
  }
);
Then(
  '{actor} is told only the host chooses the game',
  async (w, actor: Actor) => {
    expect(await w.s.read(hostChoosesGameShown, actor)).toBe(true);
  }
);
Then(
  '{actor} is not offered to pick the game for the space',
  async (w, actor: Actor) => {
    expect(await w.s.read(pickGameOffered, actor, gameOf(w).shared.id)).toBe(
      false
    );
  }
);
Then(
  '{actor} is not offered to go back to the game choice',
  async (w, actor: Actor) => {
    expect(await w.s.read(goBackToGameChoiceOffered, actor)).toBe(false);
  }
);
Then('{actor} is told the host leads the space', async (w, actor: Actor) => {
  expect(await w.s.read(hostLeadsShown, actor)).toBe(true);
});
