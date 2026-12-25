import { openFriendsList } from '@libs/friends-harness-ts/friends-actions';
import { pendingRequestStored } from '@libs/friends-harness-ts/relationship-reads';
import { actorUi, scenarioAction } from '@libs/harness-ts/actor-ui';
import { Then, When } from '@libs/harness-ts/define';
import { accountIdOf } from '@libs/harness-ts/identity';
import { visible } from '@libs/harness-ts/observations';
import type { Actor } from '@libs/harness-ts/parameter-types';
import { backToTabs } from '@libs/harness-ts/shell-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';

const signIn = scenarioAction({
  name: 'lobbySignIn',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get('lobby-sign-in').tap();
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
When('{actor} chooses to sign in from Spaces', async (w, actor: Actor) =>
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

const completeProfile = scenarioAction({
  name: 'completeProfile',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get('lobby-complete-profile').tap();
  },
});
When(
  '{actor} chooses to complete her profile from Spaces',
  async (w, actor: Actor) => {
    await w.s.apply(backToTabs, actor);
    await w.s.apply(completeProfile, actor);
  }
);
Then('{actor} can edit her username', async (w, actor: Actor) => {
  await w.s.until((s) => visible(s, actor, [Handles.profileUsernameInput]));
});
