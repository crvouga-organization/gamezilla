import { openFindingAnOpponentIfAny } from '@libs/game-matchmaking-harness-ts/opponent-seeking';
import { readGameSessionScreenText } from '@libs/game-session-harness-ts/game-session-reads';
import { scenarioAction } from '@libs/harness-ts/actor-ui';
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
