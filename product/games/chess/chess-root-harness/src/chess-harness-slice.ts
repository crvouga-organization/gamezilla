import { CHESS_HARNESS_ACTIONS } from '@product/chess-puzzle-harness/chess-actions';
import { seedChessPuzzlesForHarness } from '@product/chess-puzzle-harness/chess-harness-seed';
import { nextPuzzleDifferent } from '@product/chess-puzzle-harness/chess-properties';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import { changeGameSession } from './chess-game-session-board';
import { CHESS_MULTIPLAYER_BOARD_ACTIONS } from './chess-multiplayer-board';
import { focusChessScreen } from './chess-screen-reads';
import { setGameSessionParticipation } from './game-session-participation';

export const CHESS_HARNESS_SLICE: HarnessSlice = {
  name: 'game:chess',
  seedServer: seedChessPuzzlesForHarness,
  actions: [
    ...CHESS_HARNESS_ACTIONS,
    changeGameSession,
    ...CHESS_MULTIPLAYER_BOARD_ACTIONS,
    focusChessScreen,
    setGameSessionParticipation,
  ],
  properties: [nextPuzzleDifferent],
};
