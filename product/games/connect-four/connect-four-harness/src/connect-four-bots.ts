import {
  dropDisc,
  legalColumns,
} from '@product/connect-four-shared/connect-four';
import { configureGameSession } from '@product/game-session-harness/game-session-ui';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { connectFourView } from './board-reads';
import { establishConnectFour } from './connect-four-actions';

export const establishConnectFourBotPosition = scenarioAction({
  name: 'establishConnectFourBotPosition',
  act: async (s, moves: readonly number[]) => {
    await Promise.resolve(
      establishConnectFour.act(s, {
        red: 'alice',
        yellow: 'bot',
        active: false,
      })
    );
    await configureGameSession(s, 'alice', {
      operation: 'difficulty',
      side: 'black',
      difficulty: 'hard',
    });
    await configureGameSession(s, 'alice', { operation: 'ready' });
    await configureGameSession(s, 'alice', { operation: 'start' });
    for (const [index, column] of moves.entries()) {
      const view = await connectFourView(s);
      await configureGameSession(s, 'alice', {
        operation: 'move',
        uci: String(column),
        ply: view.game.moves.length,
      });
      if (index < moves.length - 1) await s.session.advanceTime(1000);
    }
  },
});

export async function connectFourBotTactics(s: ProductHarness) {
  const view = await connectFourView(s);
  return {
    result: view.game.result,
    immediateOpponentWin: legalColumns(view.game).some(
      (column) => dropDisc(view.game, column)?.result === view.game.turn
    ),
  };
}
