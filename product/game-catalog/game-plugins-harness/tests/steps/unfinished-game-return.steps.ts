import { expect } from 'bun:test';
import { openFindingAnOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import {
  type ReturnOffered,
  returnToGame,
  returnToGameOffered,
  seekOpponentOffered,
} from '@product/game-matchmaking-harness/return-to-game';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import {
  attemptGoBackToGameChoice,
  pickGameOffered,
} from '@product/game-session-harness/space-game-choice';
import {
  returnToLobby,
  startSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import {
  returnToTabs,
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { otherDevice } from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { anotherGame, gameOf } from './game-world';
import { actingDevice } from './matched-game';

const OFFER_SETTLES_MS = 15_000;

async function offered(
  w: HarnessWorld,
  device: string,
  game: Exclude<ReturnOffered, null>
): Promise<void> {
  await w.s.apply(focusActor, device);
  expect(
    await w.s.until((s) => returnToGameOffered(s, device), {
      maxMs: OFFER_SETTLES_MS,
      pred: (shown) => shown === game,
    })
  ).toBe(game);
}

async function notOffered(
  w: HarnessWorld,
  device: string,
  game: Exclude<ReturnOffered, null>
): Promise<void> {
  await w.s.apply(focusActor, device);
  expect(
    await w.s.until((s) => returnToGameOffered(s, device), {
      maxMs: OFFER_SETTLES_MS,
      pred: (shown) => shown !== game,
    })
  ).not.toBe(game);
}

async function seekShown(w: HarnessWorld, device: string): Promise<boolean> {
  await w.s.apply(focusActor, device);
  return w.s.read(seekOpponentOffered, device);
}

Given(
  '{actor} is hosting a space on her/his other device',
  async (w, actor: string) => {
    if ((await w.s.read(signedInAccountOf, actor)) === null)
      await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(signInWithGoogleAsAccount, otherDevice(actor), actor);
    await w.s.apply(returnToTabs, otherDevice(actor));
    await w.s.apply(startSpace, otherDevice(actor));
  }
);
Given(
  '{actor} has picked another game for the space',
  async (w, actor: string) => {
    await w.s.apply(focusActor, actor);
    await w.s.apply(attemptGoBackToGameChoice, actor, gameOf(w).shared.id);
    await w.s.apply(
      openSpaceMode,
      actor,
      'vs-human',
      anotherGame(w, 'matchmaking').shared.id
    );
  }
);

When(
  '{actor} goes back to the lobby on her/his other device',
  (w, actor: string) => w.s.apply(returnToLobby, otherDevice(actor))
);
When(
  '{actor} opens finding an opponent for another game',
  async (w, actor: string) => {
    const other = anotherGame(w, 'matchmaking').shared.id;
    await w.s.apply(focusActor, actor);
    await w.s.apply(attemptGoBackToGameChoice, actor, gameOf(w).shared.id);
    if (!(await w.s.read(pickGameOffered, actor, other))) {
      await w.s.apply(stopSpace, actor);
      await w.s.apply(startSpace, actor);
    }
    await w.s.apply(openFindingAnOpponent, actor, other);
  }
);
When(
  '{actor} opens finding an opponent on her/his other device',
  async (w, actor: string) => {
    await w.s.apply(focusActor, otherDevice(actor));
    await w.s.apply(
      openFindingAnOpponent,
      otherDevice(actor),
      gameOf(w).shared.id
    );
  }
);
When('{actor} returns to her/his matched game', async (w, actor: string) => {
  await w.s.apply(focusActor, actor);
  await w.s.apply(returnToGame, actor);
});

Then('{actor} is offered to return to the game session', (w, actor: string) =>
  offered(w, actor, 'custom')
);
Then(
  '{actor} is offered to return to the game session on her/his other device',
  (w, actor: string) => offered(w, otherDevice(actor), 'custom')
);
Then(
  '{actor} is not offered to return to the game session',
  (w, actor: string) => notOffered(w, actingDevice(w, actor), 'custom')
);
Then(
  '{actor} is offered to return to her/his matched game',
  (w, actor: string) => offered(w, actingDevice(w, actor), 'matched')
);
Then(
  '{actor} is offered to return to her/his matched game on her/his other device',
  (w, actor: string) => offered(w, otherDevice(actor), 'matched')
);
Then(
  '{actor} is not offered to return to her/his matched game',
  (w, actor: string) => notOffered(w, actingDevice(w, actor), 'matched')
);
Then('{actor} is offered to seek an opponent', async (w, actor: string) => {
  expect(await seekShown(w, actor)).toBe(true);
});
Then('{actor} is not offered to seek an opponent', async (w, actor: string) => {
  expect(await seekShown(w, actor)).toBe(false);
});
Then(
  '{actor} is not offered to seek an opponent on her/his other device',
  async (w, actor: string) => {
    const device = otherDevice(actor);
    await w.s.apply(focusActor, device);
    expect(
      await w.s.until((s) => seekOpponentOffered(s, device), {
        maxMs: OFFER_SETTLES_MS,
        pred: (shown) => !shown,
      })
    ).toBe(false);
  }
);
