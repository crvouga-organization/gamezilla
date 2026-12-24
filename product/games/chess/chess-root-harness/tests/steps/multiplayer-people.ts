import { CHESS_GAME_ID } from '@product/chess-root-harness/chess-playable';
import { prepareNamedFriend } from '@product/friends-harness/setup-friend-request';
import { givenGameSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import { attemptPickGame } from '@product/game-session-harness/space-game-choice';
import {
  openProfileEdit,
  setUsername,
} from '@product/profile-harness/profile-actions';
import { readProfileTabUsername } from '@product/profile-harness/profile-ui-reads';
import { usernameKey } from '@product/profile-harness/remembered-username';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

async function accountNamed(w: HarnessWorld, person: string, username: string) {
  if ((await w.s.read(signedInAccountOf, person)) === null)
    await w.s.apply(signInWithGoogle, person);
  await w.s.apply(backToTabs, person);
  if ((await w.s.read(readProfileTabUsername, person)) === username) return;
  await w.s.apply(openProfileEdit, person);
  await w.s.apply(setUsername, person, username);
}

export async function multiplayerPeople(
  w: HarnessWorld,
  people: readonly string[]
) {
  for (const person of people) {
    const given = w.memo.get(usernameKey(person));
    if (typeof given === 'string') await accountNamed(w, person, given);
    else await prepareNamedFriend(w.s, person);
    await w.s.apply(givenGameSpace, person);
    await w.s.apply(attemptPickGame, person, CHESS_GAME_ID);
  }
}
