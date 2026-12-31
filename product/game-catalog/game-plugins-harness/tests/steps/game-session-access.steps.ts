import { expect } from 'bun:test';
import {
  openBilling,
  subscribeToOffer,
} from '@product/billing-harness/billing-actions';
import { subscriptionShown } from '@product/billing-harness/billing-reads';
import { observeSubscription } from '@product/billing-harness/provider-scenarios';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import {
  attemptGameSessionBoundary,
  readGameSessionBoundary,
} from '@product/game-session-harness/game-session-boundary';
import { joinGameSessionsAsGuest } from '@product/game-session-harness/game-session-lineup';
import { readGameSessionProbe } from '@product/game-session-harness/game-session-probe';
import { readGameSessionRefusal } from '@product/game-session-harness/game-session-screen';
import { openSpaceLink } from '@product/spaces-harness/space-actions';
import { shownSpaceLink } from '@product/spaces-harness/take-space-link';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { inSpace, toldOf } from './game-session-set-up-world';
import { backToGameSessions, gameOf, hostOf, spaceLinkOf } from './game-world';

const SUBSCRIPTION_MS = 20_000;

export async function tryToWatch(
  w: HarnessWorld,
  actor: string,
  link: string
): Promise<void> {
  await w.s.apply(openSpaceLink, actor, link);
  await w.s.apply(attemptGameSessionBoundary, actor, {
    spaceId: link.split('/space/')[1] ?? '',
  });
}

export async function seesNoGameSession(
  w: HarnessWorld,
  actor: string
): Promise<void> {
  expect(await w.s.read(readGameSessionProbe, actor)).toBeNull();
  const reply = await w.s.read(readGameSessionBoundary, actor);
  if (reply !== null)
    expect(reply).toEqual({ reason: 'not in the space', disclosed: false });
}

Given("{actor} is a guest in Alice's space", async (w, person: string) => {
  await w.s.apply(
    joinGameSessionsAsGuest,
    gameOf(w).shared.id,
    hostOf(w),
    person
  );
});
Given("{actor} is a subscriber in Alice's space", async (w, person: Actor) => {
  await w.s.apply(signInWithGoogle, person);
  await w.s.apply(openBilling, person);
  await w.s.apply(subscribeToOffer, person);
  await inSpace(w, person);
});
Given(
  "{actor}'s subscription entitlement has ended",
  async (w, person: Actor) => {
    const settingUp = w.memo.get('game-session-before') !== undefined;
    const ownSpace = settingUp ? null : await w.s.read(shownSpaceLink, person);
    await w.s.apply(openBilling, person);
    await w.s.apply(subscribeToOffer, person);
    await w.s.apply(observeSubscription, person, 'cancel_now');
    await w.s.until((s) => subscriptionShown(s, person), {
      pred: (shown) => shown?.state === 'ended',
      maxMs: SUBSCRIPTION_MS,
    });
    if (ownSpace === null) await backToGameSessions(w, person);
    else await w.s.apply(openSpaceLink, person, ownSpace);
  }
);

When('{actor} watches the game session', async (w, actor: string) => {
  await w.s.apply(openGameSessions, actor, gameOf(w).shared.id);
});
Then('{actor} is told she is watching', async (w, actor: string) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get('game-session-watching').expect.visible();
});
When('{actor} tries to watch the game session', async (w, actor: string) =>
  tryToWatch(w, actor, await spaceLinkOf(w))
);

Then('{actor} cannot see the game session', async (w, actor: string) =>
  seesNoGameSession(w, actor)
);
Then('{actor} is told she is not in the space', async (w, actor: string) => {
  expect(await w.s.read(readGameSessionRefusal, actor)).toBe(
    'not in the space'
  );
});
Then(
  '{actor} is told only the creator sets up the game session',
  async (w, actor: string) =>
    toldOf(
      w,
      actor,
      'only the creator configures the Game Session',
      'only the creator'
    )
);
