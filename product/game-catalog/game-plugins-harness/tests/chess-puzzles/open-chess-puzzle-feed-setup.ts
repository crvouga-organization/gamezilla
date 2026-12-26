import { pickGame } from '@product/game-session-harness/game-navigation';
import { openPuzzleFeedSettings } from '@product/game-session-harness/puzzle-feed';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

export async function openChessPuzzleFeedSetup(s: OpenHarness, actor: string) {
  const ui = await s.read(actorUi, actor);
  if (!(await ui.get(Handles.gameChoice('puzzle')).isVisible()))
    await s.apply(pickGame, actor, 'chess');
  await s.apply(openPuzzleFeedSettings, actor);
}
