import {
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import {
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { multiplayerBoardShown } from './multiplayer-board';
import { shownBoardPosition } from './multiplayer-review';

async function roomRecordsPlayBegun(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const { gameId } = await multiplayerBoardShown(s, actor);
  if (gameId === null) return false;
  const room = await s.harness.roomNode.services.read(matchRoomTopic(gameId));
  return matchRoomGame(room)?.execution?.started === true;
}

export const waitForMatchedPlay = scenarioAction({
  name: 'waitForMatchedPlay',
  act: async (s, actor: string, gameId: string) => {
    const simulation = s.harness.composition.app.turnGames.simulation(gameId);
    if (simulation === undefined)
      throw new Error(`${gameId} has no simulation`);
    await pollUntil(
      s,
      async () => {
        const position = await shownBoardPosition(s, actor);
        if (position === null) return null;
        const state = simulation.codec.decode(position);
        return state !== null &&
          (simulation.phase?.(state) ?? 'running') === 'running' &&
          (await roomRecordsPlayBegun(s, actor))
          ? true
          : null;
      },
      {
        maxMs: 30_000,
        stepMs: 25,
        description: `${gameId}'s play beginning`,
      }
    );
  },
});
