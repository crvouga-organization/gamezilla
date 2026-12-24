import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { waitForOneOf } from '@product/spaces-harness/space-ui';
import { Handles } from '@product/test-ids-shared/handles';

const BACK_OR_REFUSAL = [
  Handles.gameMenu('chess'),
  Handles.spaceHostChoosesGame,
  Handles.statusConnectionMissing,
] as const;

export const attemptLeaveChessMenu = scenarioAction({
  name: 'attemptLeaveChessMenu',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    if (!(await ui.get(Handles.gameChoice('puzzle')).isVisible())) return;
    await ui.get(Handles.navBack).tap();
    await waitForOneOf(
      s,
      actorId,
      BACK_OR_REFUSAL,
      'the game choice, or why not'
    );
  },
});
