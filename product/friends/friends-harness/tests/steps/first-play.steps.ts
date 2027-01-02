import { openFriendsList } from '@product/friends-harness/friends-actions';
import { pendingRequestStored } from '@product/friends-harness/relationship-reads';
import { openProfileEdit } from '@product/profile-harness/profile-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { Then, When } from '@product/test-world-harness/define';
import { accountIdOf } from '@product/test-world-harness/identity';
import { visible } from '@product/test-world-harness/observations';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { openAccountScreen } from '@product/test-world-harness/sign-in-method-actions';

const signIn = scenarioAction({
  name: 'accountSignIn',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await openAccountScreen(s, ui);
    await ui.get(Handles.accountSignIn).tap();
  },
});
const addSuggestion = scenarioAction({
  name: 'addSuggestion',
  act: async (s, actor: string, other: string) => {
    const ui = await actorUi(s, actor);
    const id = await accountIdOf(s, other);
    await ui.get('recommended-friends-section').expect.visible();
    await ui.get(`recommended-friend-add-${id}`).tap();
  },
});
When('{actor} chooses to sign in from her account', async (w, actor: Actor) =>
  w.s.apply(signIn, actor)
);
Then('{actor} can choose a sign-in method', async (w, actor: Actor) => {
  await w.s.until((s) => visible(s, actor, [Handles.authMethodGoogle]));
});
When(
  '{actor} sends {actor} a friend request from the suggested players',
  async (w, actor: Actor, other: Actor) => {
    await w.s.apply(openFriendsList, actor);
    await w.s.apply(addSuggestion, actor, other);
  }
);
Then(
  '{actor} has a pending friend request from {actor}',
  async (w, to: Actor, from: Actor) => {
    await w.s.until((s) => pendingRequestStored(s, from, to));
  }
);

const openUsername = scenarioAction({
  name: 'openUsername',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(Handles.profileEditUsername).tap();
  },
});
When('{actor} opens her username from her profile', async (w, actor: Actor) => {
  await w.s.apply(openProfileEdit, actor);
  await w.s.apply(openUsername, actor);
});
Then('{actor} can edit her username', async (w, actor: Actor) => {
  await w.s.until((s) => visible(s, actor, [Handles.profileUsernameInput]));
});
