import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

export async function openChessPuzzleChallenge(
  s: OpenHarness,
  actor: string,
  screen: 'puzzle-sprint' | 'puzzle-survival'
) {
  const ui = await s.read(actorUi, actor);
  if (!(await ui.get(Handles.gameChoice(screen)).isVisible()))
    await s.apply(pickGame, actor, 'chess');
  await s.apply(openGameChoice, actor, screen);
}
