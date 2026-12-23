import { pickGame } from '@product/game-session-harness/game-navigation';
import { openPuzzleFeedSettings } from '@product/game-session-harness/puzzle-feed';
import { actorUi } from '@product/app-harness/actor-ui';
import type { OpenHarness } from '@product/app-harness/open-harness';
import { Handles } from '@product/test-ids-shared/handles';

export async function openChessPuzzleSetup(s: OpenHarness, actor: string) {
  const ui = await s.read(actorUi, actor);
  if (!(await ui.get(Handles.gameChoice('puzzle')).isVisible()))
    await s.apply(pickGame, actor, 'chess');
  await s.apply(openPuzzleFeedSettings, actor);
}
