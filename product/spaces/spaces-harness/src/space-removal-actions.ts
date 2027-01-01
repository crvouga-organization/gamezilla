import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { SPACE_WAIT_MS, tapSpaceAction } from './space-ui';

export const openSpaceMembers = scenarioAction({
  name: 'openSpaceMembers',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    if (await ui.get(Handles.spaceRemoveSuccess).isVisible())
      await ui
        .get(Handles.spaceMutationDismiss)
        .tap({ timeoutMs: SPACE_WAIT_MS });
    if (await ui.get(Handles.spaceShareClose).isVisible())
      await ui.get(Handles.spaceShareClose).tap({ timeoutMs: SPACE_WAIT_MS });
    if (await ui.get(Handles.spaceMembersClose).isVisible()) return;
    await tapSpaceAction(s, actor, Handles.spaceMembersButton);
    await s.session.waitForIdle();
  },
});

export const openSpaceShare = scenarioAction({
  name: 'openSpaceShare',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    if (await ui.get(Handles.spaceShareClose).isVisible()) return;
    await Promise.resolve(openSpaceMembers.act(s, actor));
    await ui.get(Handles.spaceInviteFriends).tap({ timeoutMs: SPACE_WAIT_MS });
    await ui
      .get(Handles.spaceShareClose)
      .expect.visible({ timeoutMs: SPACE_WAIT_MS });
  },
});

export const removePersonFromSpace = scenarioAction({
  name: 'removePersonFromSpace',
  act: async (s, actor: string, memberId: string) => {
    await Promise.resolve(openSpaceMembers.act(s, actor));
    const ui = await actorUi(s, actor);
    await ui
      .get(Handles.spaceRemovePerson(memberId))
      .tap({ timeoutMs: SPACE_WAIT_MS });
    await ui.get(Handles.spaceRemoveConfirm).tap({ timeoutMs: SPACE_WAIT_MS });
    await ui
      .get(Handles.spaceRemoveConfirm)
      .expect.hidden({ timeoutMs: SPACE_WAIT_MS });
  },
});

export const closeSpaceShare = scenarioAction({
  name: 'closeSpaceShare',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    if (await ui.get(Handles.spaceShareClose).isVisible())
      await ui.get(Handles.spaceShareClose).tap({ timeoutMs: SPACE_WAIT_MS });
    if (await ui.get(Handles.spaceRemoveSuccess).isVisible())
      await ui
        .get(Handles.spaceMutationDismiss)
        .tap({ timeoutMs: SPACE_WAIT_MS });
    await ui.get(Handles.spaceMembersClose).tap({ timeoutMs: SPACE_WAIT_MS });
  },
});
