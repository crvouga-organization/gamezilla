import { pickGame } from '@libs/game-session-harness-ts/game-navigation';
import { openPuzzleFeedSettings } from '@libs/game-session-harness-ts/puzzle-feed';
import { actorUi } from '@libs/harness-ts/actor-ui';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { Handles } from '@libs/test-ids-shared-ts/handles';

export async function openChessPuzzleSetup(s: OpenHarness, actor: string) {
  const ui = await s.read(actorUi, actor);
  if (!(await ui.get(Handles.gameChoice('puzzle')).isVisible()))
    await s.apply(pickGame, actor, 'chess');
  await s.apply(openPuzzleFeedSettings, actor);
}
