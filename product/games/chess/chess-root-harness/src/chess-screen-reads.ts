import { openFindingAnOpponentIfAny } from '@product/game-matchmaking-harness/opponent-seeking';
import { readGameSessionScreenText } from '@product/game-session-harness/game-session-reads';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { CHESS_GAME_ID } from './chess-playable';

export const focusChessScreen = scenarioAction({
  name: 'focusChessScreen',
  act: async (s, actor: string) => {
    if ((await readGameSessionScreenText(s, actor)) !== null) return;
    await Promise.resolve(
      openFindingAnOpponentIfAny.act(s, actor, CHESS_GAME_ID)
    );
  },
});
