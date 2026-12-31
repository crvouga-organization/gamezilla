import { ChessBoardFlows } from '@product/chess-board-core-shared/flows';
import {
  chessBoardProbeTestId,
  chessBoardPromotionTestId,
  chessBoardSquareTestId,
  parseChessBoardProbe,
} from '@product/chess-board-core-shared/probe';
import type { MatchedGameMove } from '@product/game-matchmaking-harness/multiplayer-board';
import { sendMoveFromBoard } from '@product/game-matchmaking-harness/multiplayer-board';
import {
  bringMultiplayerMoveList,
  pressFlipMultiplayerBoard,
  reviewMultiplayerMoves,
} from '@product/game-matchmaking-harness/multiplayer-review';
import { openMatchedGame } from '@product/game-matchmaking-harness/opponent-seeking';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  ensureActor,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { squareOf } from './chess-board-input';
import { CHESS_GAME_ID } from './chess-playable';

const BOARD = Handles.multiplayerBoard;
const MOVE_LIST_PLY_LIMIT = 1_000;

function openChessMatches(s: ProductHarness, actor: string) {
  return Promise.resolve(openMatchedGame.act(s, actor, CHESS_GAME_ID));
}

export type ShownMultiplayerBoard = {
  readonly gameId: string | null;
  readonly facing: 'white' | 'black' | null;
  readonly pieces: string | null;
  readonly canMovePiece: boolean;
  readonly earlierPosition: boolean;
  readonly told: string | null;
};

const NO_BOARD: ShownMultiplayerBoard = {
  gameId: null,
  facing: null,
  pieces: null,
  canMovePiece: false,
  earlierPosition: false,
  told: null,
};

export async function shownMultiplayerBoard(
  s: ProductHarness,
  actor: string
): Promise<ShownMultiplayerBoard> {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  if (
    !(await ui.get('multiplayer-game').isVisible()) ||
    !(await ui.get(BOARD).isVisible())
  )
    return NO_BOARD;
  const probe = ui.get(chessBoardProbeTestId(BOARD));
  const board = parseChessBoardProbe(await probe.text());
  const reviewing = ui.get('multiplayer-reviewing');
  const earlierPosition = await reviewing.isVisible();
  return {
    earlierPosition,
    told: earlierPosition ? await reviewing.text() : null,
    gameId: await ui.get('multiplayer-game').attribute('data-game-id'),
    facing: board.orientation,
    pieces: board.fen.split(' ')[0] ?? null,
    canMovePiece: board.interactive,
  };
}

export async function multiplayerPosition(s: ProductHarness, actor: string) {
  await bringToFront(s, actor);
  return new ChessBoardFlows(await actorUi(s, actor), BOARD).readProbe();
}

async function movePly(
  s: ProductHarness,
  actor: string,
  san: string
): Promise<number> {
  const ui = await actorUi(s, actor);
  await bringMultiplayerMoveList(s, actor);
  for (let ply = 1; ply <= MOVE_LIST_PLY_LIMIT; ply++) {
    const move = ui.get(`multiplayer-move-${String(ply)}`);
    if (!(await move.isVisible())) break;
    if ((await move.text()) === san) return ply;
  }
  throw new Error(`${actor}'s multiplayer move list has no move ${san}`);
}

const chooseMultiplayerMove = scenarioAction({
  name: 'chooseMultiplayerMove',
  act: async (s, actor: string, move: string | number) => {
    await openChessMatches(s, actor);
    const ply = typeof move === 'number' ? move : await movePly(s, actor, move);
    await Promise.resolve(reviewMultiplayerMoves.act(s, actor, ply));
  },
});

const tryMultiplayerPiece = scenarioAction({
  name: 'tryMultiplayerPiece',
  act: async (s, actor: string, uci: string) => {
    await ensureActor(s, actor);
    await new ChessBoardFlows(await actorUi(s, actor), BOARD).drag(
      squareOf(uci.slice(0, 2)),
      squareOf(uci.slice(2, 4))
    );
    await s.session.waitForIdle();
  },
});

export const playMultiplayerMove = scenarioAction({
  name: 'playMultiplayerMove',
  act: async (s, actor: string, move: MatchedGameMove) => {
    if ((await sendMoveFromBoard(s, actor, move)) === 'reviewing')
      await Promise.resolve(tryMultiplayerPiece.act(s, actor, move.uci));
  },
});

export const flipMultiplayerBoard = scenarioAction({
  name: 'flipMultiplayerBoard',
  act: async (s, actor: string) => {
    await openChessMatches(s, actor);
    await pressFlipMultiplayerBoard(s, actor);
    await s.session.waitForIdle();
  },
});

export const moveMultiplayerPieceWithKeyboard = scenarioAction({
  name: 'moveMultiplayerPieceWithKeyboard',
  act: async (s, actor: string, uci: string) => {
    await openChessMatches(s, actor);
    const ui = await actorUi(s, actor);
    for (const square of [uci.slice(0, 2), uci.slice(2, 4)])
      await ui
        .get(chessBoardSquareTestId(BOARD, squareOf(square)))
        .key('enter');
    await s.session.waitForIdle();
  },
});

export const chooseMatchedMove = scenarioAction({
  name: 'chooseMatchedMove',
  act: async (
    s,
    actor: string,
    gesture: 'tap' | 'drag',
    { from, to }: { from: string; to: string }
  ) => {
    const board = new ChessBoardFlows(await actorUi(s, actor), BOARD);
    await bringToFront(s, actor);
    if (gesture === 'drag') await board.drag(squareOf(from), squareOf(to));
    else {
      await board.tapSquare(squareOf(from));
      await board.tapSquare(squareOf(to));
    }
    await s.session.waitForIdle();
  },
});

export const resolveMatchedMove = scenarioAction({
  name: 'resolveMatchedMove',
  act: async (s, actor: string, choice: 'confirm' | 'cancel' | 'knight') => {
    const ui = await actorUi(s, actor);
    const id =
      choice === 'knight'
        ? chessBoardPromotionTestId(BOARD, 'n')
        : BOARD + '-' + choice;
    await ui.get(id).tap();
    await s.session.waitForIdle();
  },
});

export async function canConfirmMatchedMove(s: ProductHarness, actor: string) {
  return (await actorUi(s, actor)).get(BOARD + '-confirm').isVisible();
}

export const CHESS_MULTIPLAYER_BOARD_ACTIONS = [
  chooseMatchedMove,
  resolveMatchedMove,
  chooseMultiplayerMove,
  playMultiplayerMove,
  flipMultiplayerBoard,
  moveMultiplayerPieceWithKeyboard,
];
