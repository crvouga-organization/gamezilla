import { seekGameOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { syntheticGame } from '@product/synthetic-population-harness/synthetic-game-actions';

const WAITING_MS = 15_000;

export const lookForOpponent = scenarioAction({
  name: 'lookForOpponent',
  act: async (s, actor: string, game: string) => {
    await Promise.resolve(
      seekGameOpponent.act(s, actor, syntheticGame(game).shared.id)
    );
    await (await actorUi(s, actor))
      .get('multiplayer-waiting')
      .expect.visible({ timeoutMs: WAITING_MS });
  },
});
