import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { Handles } from '@product/test-ids-shared/handles';

export const stopAllowingSpaceName = scenarioAction({
  name: 'stopAllowingSpaceName',
  act: async (s, name: string) => {
    s.harness.teamRules.stopAllowing('spaceTitle', name);
    await s.session.waitForIdle();
  },
});

export const startAllowingSpaceName = scenarioAction({
  name: 'startAllowingSpaceName',
  act: async (s, name: string) => {
    s.harness.teamRules.startAllowing('spaceTitle', name);
    await s.session.waitForIdle();
  },
});

export const cancelRenameSpace = scenarioAction({
  name: 'cancelRenameSpace',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    const cancel = ui.get(Handles.spaceRenameCancel);
    if (!(await cancel.isVisible())) return;
    await cancel.tap();
    await cancel.expect.hidden();
    await ui.get(Handles.spaceMembersClose).tap();
  },
});
