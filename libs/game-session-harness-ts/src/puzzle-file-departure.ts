import { actorUi, scenarioAction } from '@libs/harness-ts/actor-ui';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { prepareSavingPuzzleFile } from './puzzle-file-setup';
import { showLoaderPlace } from './puzzle-loader-places';

export const askToLeaveAddingPuzzles = scenarioAction({
  name: 'askToLeaveAddingPuzzles',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    const ui = await actorUi(s, who);
    await showLoaderPlace(s, who, 'load');
    await ui.get(Handles.navBack).tap();
    await s.session.waitForIdle();
  },
});

export const cancelLeavingAddingPuzzles = scenarioAction({
  name: 'cancelLeavingAddingPuzzles',
  act: async (s, actor?: string) => {
    const ui = await actorUi(s, actor ?? 'alice');
    await ui.get('pending-navigation-stay').tap();
  },
});

export const confirmLeavingAddingPuzzles = scenarioAction({
  name: 'confirmLeavingAddingPuzzles',
  act: async (s, actor?: string) => {
    const ui = await actorUi(s, actor ?? 'alice');
    await ui.get('pending-navigation-leave').tap();
    await s.session.waitForIdle();
  },
});

export const prepareChoosingPuzzleFileDeparture = scenarioAction({
  name: 'prepareChoosingPuzzleFileDeparture',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    await Promise.resolve(prepareSavingPuzzleFile.act(s, who));
    await Promise.resolve(askToLeaveAddingPuzzles.act(s, who));
  },
});

export async function readPuzzleFileDeparture(
  s: ProductHarness,
  actor = 'alice'
) {
  const ui = await actorUi(s, actor);
  return {
    followingAddingPuzzles: await ui.get('puzzle-load-content').isVisible(),
    savingPuzzleFile: await ui.get('puzzle-source-saving').isVisible(),
    leavingAddingPuzzles: await ui
      .get('pending-navigation-warning')
      .isVisible(),
  };
}
