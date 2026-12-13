import { gamePreferences } from '@libs/game-menu-client-ts/game-preferences';
import { t } from '@lingui/core/macro';
import type { Accessor } from 'solid-js';

const chess = gamePreferences('chess');

export const chessCoordinates = chess.toggle('coordinates', {
  title: () => t`Show coordinates`,
  caption: () => t`Letters and numbers that name the squares.`,
  default: true,
});

export const chessLastMove = chess.toggle('last-move', {
  title: () => t`Highlight the last move`,
  caption: () => t`Mark the squares the previous move left and reached.`,
  default: true,
});

export const chessLegalMoves = chess.toggle('legal-moves', {
  title: () => t`Show legal moves`,
  caption: () => t`Mark where a selected piece can go.`,
  default: true,
});

export const chessAutoQueen = chess.toggle('auto-queen', {
  title: () => t`Always promote to a queen`,
  caption: () => t`Skip the choice when a pawn reaches the last rank.`,
  default: false,
});

export const chessAnimation = chess.choice('animation', {
  title: () => t`Piece animation`,
  caption: () => t`How pieces slide to their new squares.`,
  default: 'normal',
  options: [
    { key: 'normal', label: () => t`Normal` },
    { key: 'fast', label: () => t`Fast` },
    { key: 'off', label: () => t`Off` },
  ],
});

export type ChessBoardLook = {
  readonly coordinates: Accessor<boolean>;
  readonly lastMove: Accessor<boolean>;
  readonly legalMoves: Accessor<boolean>;
  readonly autoQueen: Accessor<boolean>;
  readonly animation: Accessor<string>;
};

export function useChessBoardLook(): ChessBoardLook {
  return {
    coordinates: chessCoordinates.use(),
    lastMove: chessLastMove.use(),
    legalMoves: chessLegalMoves.use(),
    autoQueen: chessAutoQueen.use(),
    animation: chessAnimation.use(),
  };
}

export const CLASSROOM_LOOK: ChessBoardLook = {
  coordinates: () => chessCoordinates.default,
  lastMove: () => chessLastMove.default,
  legalMoves: () => chessLegalMoves.default,
  autoQueen: () => chessAutoQueen.default,
  animation: () => chessAnimation.default,
};
