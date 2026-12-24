import { GAME_AUTOMATIONS } from '@product/game-catalog-shared/game-automations';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import {
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { openMultiplayer } from '@product/synthetic-population-behavior-shared/game-automation';

export function syntheticGame(name?: string): HarnessGame {
  const game =
    name === undefined
      ? HARNESS_GAMES.find(
          (candidate) => candidate.shared.capabilities.matchmaking !== undefined
        )
      : HARNESS_GAMES.find(
          (candidate) =>
            candidate.label === name || candidate.shared.id === name
        );
  if (game === undefined) throw new Error(`Unknown game ${String(name)}`);
  return game;
}
export function syntheticGameAdapter(name?: string) {
  const game = syntheticGame(name);
  const automation = game.shared.automation;
  if (automation === undefined)
    throw new Error(`${game.label} has no registered automated play`);
  return automation;
}
export const givenSyntheticGameSpace = scenarioAction({
  name: 'givenSyntheticGameSpace',
  act: async (s, actor: string, name: string) => {
    await Promise.resolve(backToTabs.act(s, actor));
    await Promise.resolve(startSpace.act(s, actor));
    await openMultiplayer(
      await actorUi(s, actor),
      [{ rules: syntheticGame(name).shared.registration.rules }],
      () => 0
    );
  },
});
export const openSyntheticGame = scenarioAction({
  name: 'openSyntheticGame',
  act: async (s, actor: string, name?: string) => {
    await Promise.resolve(returnToOwnSpace.act(s, actor));
    const games =
      name === undefined
        ? GAME_AUTOMATIONS
        : [{ rules: syntheticGame(name).shared.registration.rules }];
    await openMultiplayer(await actorUi(s, actor), games, () => 0);
  },
});
export async function syntheticGameView(s: ProductHarness, actor = 'cedar') {
  const ui = await actorUi(s, actor);
  const game = ui.get('multiplayer-game');
  const visible = await game.isVisible();
  return {
    gameId: visible ? await game.attribute('data-game-id') : null,
    position: visible ? await game.attribute('data-fen') : null,
    outcome: visible ? await game.attribute('data-outcome') : null,
    reason: visible ? await game.attribute('data-reason') : null,
    canMove: visible && (await game.attribute('data-can-move')) === 'true',
    announcement: (await ui.get('multiplayer-announcement').isVisible())
      ? await ui.get('multiplayer-announcement').text()
      : null,
  };
}
