import { ChessBoardFlows } from '@product/chess-board-core-shared/flows';
import type { ChessBoardProbe } from '@product/chess-board-core-shared/probe';
import { chessBoardPromotionTestId } from '@product/chess-board-core-shared/probe';
import { operateGameSessionControls } from '@product/game-session-harness/game-session-controls';
import {
  GAME_SESSION_BOARD,
  gameSessionBoardTakes,
  playOnGameSessionBoard,
} from '@product/game-session-harness/game-session-moves';
import type { GameSessionAction } from '@product/game-session-harness/game-session-screen';
import { chooseGameSession } from '@product/game-session-harness/game-session-ui';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { promotionChoiceOf, squareOf } from './chess-board-input';

const CONFIRM_MOVE = `${GAME_SESSION_BOARD}-confirm`;

type MoveInput = Extract<GameSessionAction, { operation: 'move' }>;

async function enterMove(
  s: ProductHarness,
  actor: string,
  input: MoveInput
): Promise<void> {
  const ui = await actorUi(s, actor);
  await ui.get(GAME_SESSION_BOARD).layout();
  const board = new ChessBoardFlows(ui, GAME_SESSION_BOARD);
  await board.tapSquare(squareOf(input.uci.slice(0, 2)));
  await board.tapSquare(squareOf(input.uci.slice(2, 4)));
  const piece = input.uci[4];
  if (piece !== undefined)
    await ui
      .get(
        chessBoardPromotionTestId(GAME_SESSION_BOARD, promotionChoiceOf(piece))
      )
      .tap();
}

async function promotionAsked(
  s: ProductHarness,
  actor: string,
  input: MoveInput
): Promise<boolean> {
  if (input.uci.length !== 4) return false;
  const ui = await actorUi(s, actor);
  const board = new ChessBoardFlows(ui, GAME_SESSION_BOARD);
  return (await board.readProbe()).promotion !== null;
}

async function changeThroughGameSessionControls(
  s: ProductHarness,
  actor: string,
  input: GameSessionAction
): Promise<void> {
  if (input.operation !== 'move') {
    await operateGameSessionControls(s, actor, input);
    return;
  }
  if (!(await gameSessionBoardTakes(s, actor, input.uci))) {
    await chooseGameSession(s, actor, input);
    return;
  }
  await playOnGameSessionBoard(s, actor, async () => {
    await enterMove(s, actor, input);
    return (await promotionAsked(s, actor, input)) ? 'waiting' : 'made';
  });
}

export const changeGameSession = scenarioAction({
  name: 'changeGameSession',
  act: changeThroughGameSessionControls,
});

export const queueGameSessionMove = scenarioAction({
  name: 'queueGameSessionMove',
  act: async (s, actor: string, uci: string) => {
    await bringToFront(s, actor);
    const ui = await actorUi(s, actor);
    await ui.get(GAME_SESSION_BOARD).layout();
    const board = new ChessBoardFlows(ui, GAME_SESSION_BOARD);
    await board.tapSquare(squareOf(uci.slice(0, 2)));
    await board.tapSquare(squareOf(uci.slice(2, 4)));
    await s.session.waitForIdle();
  },
});

export const tapGameSessionSquares = scenarioAction({
  name: 'tapGameSessionSquares',
  act: async (s, actor: string, uci: string) => {
    await enterMove(s, actor, { operation: 'move', uci, ply: 0 });
    await s.session.waitForIdle();
  },
});

export const confirmGameSessionMove = scenarioAction({
  name: 'confirmGameSessionMove',
  act: async (s, actor: string) => {
    await (await actorUi(s, actor)).get(CONFIRM_MOVE).tap();
    await s.session.waitForIdle();
  },
});

export async function gameSessionMoveToConfirm(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const confirm = (await actorUi(s, actor)).get(CONFIRM_MOVE);
  return (await confirm.isVisible()) ? confirm.text() : null;
}

export async function readGameSessionBoardProbe(
  s: ProductHarness,
  actor: string
): Promise<ChessBoardProbe | null> {
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  if (await ui.get(GAME_SESSION_BOARD).isVisible())
    return new ChessBoardFlows(ui, GAME_SESSION_BOARD).readProbe();
  return null;
}
