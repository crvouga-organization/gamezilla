import { expect } from 'bun:test';
import { removeFriend } from '@product/friends-harness/friends-actions';
import { setupFriendsPair } from '@product/friends-harness/setup-friends-pair';
import {
  matchedGameOf,
  ownerOf,
  viewerOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerText,
  multiplayerView,
  shownMultiplayerText,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  openFindingAnOpponent,
  seekGameOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import { ageUsername } from '@product/profile-harness/age-username';
import {
  openProfileEdit,
  setUsername,
} from '@product/profile-harness/profile-actions';
import {
  closeSpaceScreen,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import {
  signInWithGoogle,
  signOut,
} from '@product/test-world-harness/auth-actions';
import { Given, Then } from '@product/test-world-harness/define';
import { openAccount } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { seeking } from './finding-an-opponent-world';
import { gameOf } from './game-world';
import { otherDevice, pairedAt } from './matched-game';

function open(w: HarnessWorld, device: string) {
  return w.s.apply(openFindingAnOpponent, device, gameOf(w).shared.id);
}

async function signOutPhone(w: HarnessWorld, actor: string) {
  await w.s.apply(openAccount, actor);
  await w.s.apply(signOut, actor);
}

Given(
  '{actor} signed out on her phone while seeking an opponent for the game',
  async (w, actor: string) => {
    await seeking(w, actor, '5+0');
    await otherDevice(w, actor);
    await signOutPhone(w, actor);
  }
);
Given(
  '{actor} signed out on her phone during her matched game with {actor}',
  async (w, actor: string, opponent: string) => {
    await pairedAt(w, actor, opponent);
    await signOutPhone(w, actor);
  }
);
Then(
  "{actor} cannot see the account's matched game on her phone",
  async (w, actor: string) => {
    expect((await w.s.read(multiplayerView, actor)).game).toBeNull();
    expect(
      await w.s.read(multiplayerText, actor, 'multiplayer-game')
    ).toBeNull();
  }
);

Given(
  '{actor} renamed herself to {username} during her matched game with {actor}',
  async (w, actor: string, name: string, opponent: string) => {
    await w.s.apply(signInWithGoogle, actor);
    await pairedAt(w, actor, opponent);
    await open(w, actor);
    await w.s.apply(ageUsername, actor);
    await w.s.apply(openProfileEdit, actor);
    await w.s.apply(setUsername, actor, name);
  }
);
Then(
  "{actor} sees his opponent's username is {username}",
  async (w, actor: string, name: string) => {
    await open(w, actor);
    await w.s.until(
      (s) => shownMultiplayerText(s, actor, 'multiplayer-opponent'),
      { pred: (shown) => shown?.includes(name) === true }
    );
    expect(
      await w.s.read(shownMultiplayerText, actor, 'multiplayer-opponent')
    ).toContain(name);
  }
);
Given(
  '{actor} stopped her space during her matched game with {actor}',
  async (w, actor: string, opponent: string) => {
    await pairedAt(w, actor, opponent);
    await open(w, actor);
    await w.s.apply(stopSpace, actor);
  }
);
Given(
  '{actor} removed {actor} from her friends list during their matched game',
  async (w, actor: string, opponent: string) => {
    await setupFriendsPair(w.s, actor, opponent);
    await pairedAt(w, actor, opponent);
    await w.s.apply(closeSpaceScreen, actor);
    await w.s.apply(removeFriend, actor, opponent);
    expect((await matchedGameOf(w, actor)).outcome).toBe('ongoing');
  }
);

Then(
  "{actor} cannot be paired with {actor}'s deleted account",
  async (w, actor: string, deleted: string) => {
    await w.s.apply(seekGameOpponent, actor, gameOf(w).shared.id);
    await w.s.apply(pairGameOpponents, actor);
    await w.s.until(async (s) => (await multiplayerView(s, actor)).search, {
      pred: (search) => search?.standing === 'waiting',
    });
    expect((await w.s.read(multiplayerView, actor)).game).toBeNull();
    expect(
      (await w.s.read(multiplayerView, deleted)).search?.standing
    ).not.toBe('waiting');
  }
);
Then(
  "{actor} is not shown {actor}'s deleted personal details",
  async (w, actor: string, deleted: string) => {
    await open(w, actor);
    await w.s.until(
      (s) => shownMultiplayerText(s, actor, 'multiplayer-opponent'),
      { pred: (shown) => shown?.includes('Deleted account') === true }
    );
    const label = await w.s.read(
      shownMultiplayerText,
      actor,
      'multiplayer-opponent'
    );
    expect(label).toContain('Deleted account');
    expect(label).not.toContain(deleted);
  }
);

Then(
  '{actor} sees he won the matched game by account deletion',
  async (w, actor: string) => {
    const owner = await ownerOf(w, actor);
    const device = viewerOf(w, actor);
    await w.s.until(
      async (s) => (await multiplayerView(s, device)).game?.outcome,
      { pred: (outcome) => outcome !== undefined && outcome !== 'ongoing' }
    );
    const game = await matchedGameOf(w, device);
    expect(game.outcome).toBe(game.white_id === owner ? 'white' : 'black');
    expect(game.reason).toBe('account deletion');
  }
);
