import { chooseChessMove } from '@product/chess-rules-shared/automated-move';
import type { TurnGame } from '@product/game-session-shared/game-definition';
import { isSquare } from '@platform/chess-board-core-shared/geometry';
import {
  chessBoardPromotionTestId,
  chessBoardSquareTestId,
} from '@platform/chess-board-core-shared/probe';

export const chessAutomation: TurnGame['turnAutomation'] = {
  choose: (position, random, _hand, strength = 'medium') =>
    chooseChessMove(position, random, strength)?.lan ?? null,
  async perform(ui, board, action) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(action))
      throw new Error('Invalid automated Chess action');
    for (const square of [action.slice(0, 2), action.slice(2, 4)]) {
      if (!isSquare(square)) throw new Error('Invalid automated Chess action');
      const target = ui.get(chessBoardSquareTestId(board, square));
      await target.wait('enabled');
      await target.key('enter');
    }
    const promotion = action[4];
    if (
      promotion === 'q' ||
      promotion === 'r' ||
      promotion === 'b' ||
      promotion === 'n'
    )
      await ui.get(chessBoardPromotionTestId(board, promotion)).tap();
  },
};
