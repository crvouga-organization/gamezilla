import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { refuseOfferedMove } from '@product/chess-board-harness/authority-actions';
import type { BoardWorld } from '@product/chess-board-harness/board-world';
import {
  CHESS_BOARD,
  CHESS_BOARD_TARGET,
  movePiece,
  setupBoard,
} from '@product/chess-board-harness/chess-board';
import { finishEarlierAnimation } from '@product/chess-board-harness/lifecycle-actions';
import {
  moveSeparatePiece,
  preparePair,
} from '@product/chess-board-harness/pair-actions';
import { pairOf } from '@product/chess-board-harness/pair-world';
import { INITIAL } from '@product/chess-board-harness/positions';

function lateReset(world: BoardWorld) {
  const { app } = world;
  const slot = app.motion.earlierCompletion;
  const finish = slot.callback;
  slot.callback = () => {
    finish?.();
    app.configure({
      fen: INITIAL,
      fenSyncKey: (app.config().fenSyncKey ?? 0) + 1,
    });
  };
  return finishEarlierAnimation.act(world);
}

const delayedRollback: typeof movePiece.act = (world, from, to, keyboard) => {
  const { app, session } = world;
  const fen = app.probe().fen;
  return Promise.resolve(movePiece.act(world, from, to, keyboard)).then(() => {
    if (app.probe().fen !== fen)
      session.ports.timers.setTimeout(() => {
        app.configure({ fen, fenSyncKey: (app.config().fenSyncKey ?? 0) + 1 });
      }, 150);
  });
};

function pieceOn(host: HTMLElement, square: string): HTMLElement | null {
  return host.querySelector(`[data-piece-square="${square}"]`);
}

const leavesAPieceBehind: typeof movePiece.act = async (
  world,
  from,
  to,
  keyboard
) => {
  const { app } = world;
  const { fen } = app.probe();
  const left = pieceOn(app.host, from)?.cloneNode(true);
  await Promise.resolve(movePiece.act(world, from, to, keyboard));
  if (left && app.probe().fen !== fen) app.host.append(left);
};

const movesOnBothBoards: typeof moveSeparatePiece.act = async (
  world,
  side,
  from = 'e2',
  to = 'e4'
) => {
  await Promise.resolve(moveSeparatePiece.act(world, side, from, to));
  const neighbour = pieceOn(pairOf(world).second.host, from);
  if (side === 'first' && neighbour) neighbour.dataset['pieceSquare'] = to;
};

export const BOARD_DEFECTS: readonly KnownDefect[] = [
  {
    name: 'a board that still shows a piece where it stood before its move',
    breaks: 'chess-board.paint',
    faulty: systemTarget({
      ...CHESS_BOARD,
      id: 'games/chess/board@leaves-a-piece-behind',
      actions: [
        { ...movePiece, act: leavesAPieceBehind },
        refuseOfferedMove,
        finishEarlierAnimation,
      ],
    }),
    correct: CHESS_BOARD_TARGET,
  },
  {
    name: 'two boards that share what they paint',
    breaks: 'chess-board.independence',
    faulty: systemTarget({
      ...CHESS_BOARD,
      id: 'games/chess/board@paints-both-boards',
      actions: [
        preparePair,
        { ...moveSeparatePiece, act: movesOnBothBoards },
        refuseOfferedMove,
        finishEarlierAnimation,
      ],
    }),
    correct: CHESS_BOARD_TARGET,
  },
  {
    name: 'an animation that restores its starting position on completion',
    breaks: 'chess-board.motion-settles',
    faulty: systemTarget({
      ...CHESS_BOARD,
      id: 'games/chess/board@delayed-rollback',
      actions: [
        { ...movePiece, act: delayedRollback },
        refuseOfferedMove,
        finishEarlierAnimation,
      ],
    }),
    correct: CHESS_BOARD_TARGET,
  },
  {
    name: 'a board that keeps the move the activity refused',
    breaks: 'chess-board.refusal-restores-position',
    faulty: systemTarget({
      ...CHESS_BOARD,
      id: 'games/chess/board@ignores-refusal',
      actions: [
        movePiece,
        { ...refuseOfferedMove, act: () => undefined },
        finishEarlierAnimation,
      ],
    }),
    correct: CHESS_BOARD_TARGET,
  },
  {
    name: 'a canceled animation that restores a stale board position',
    breaks: 'chess-board.superseded-arrivals',
    faulty: systemTarget({
      ...CHESS_BOARD,
      id: 'games/chess/board@late-reset',
      actions: [
        movePiece,
        setupBoard,
        refuseOfferedMove,
        { ...finishEarlierAnimation, act: lateReset },
      ],
    }),
    correct: CHESS_BOARD_TARGET,
  },
];
