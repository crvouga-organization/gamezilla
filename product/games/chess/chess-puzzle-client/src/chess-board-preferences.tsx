import { t } from '@lingui/core/macro';
import { gamePreferences } from '@product/game-menu-client/game-preferences';
import type { Accessor } from 'solid-js';
import {
  chessBoardTheme,
  chessCoordinatePlacement,
  chessPieceSet,
  chessPremoves,
} from './chess-board-style-preferences';

const chess = gamePreferences('chess');

export const chessCoordinates = chess.toggle('coordinates', {
  title: () => t`Show coordinates`,
  caption: () => t`Letters and numbers that name the squares.`,
  default: true,
});

export const chessLastMove = chess.toggle('last-move', {
  synced: true,
  title: () => t`Highlight the last move`,
  caption: () => t`Mark the squares the previous move left and reached.`,
  default: true,
});

export const chessLegalMoves = chess.toggle('legal-moves', {
  synced: true,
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
  readonly coordinatePlacement?: Accessor<string> | undefined;
  readonly lastMove: Accessor<boolean>;
  readonly legalMoves: Accessor<boolean>;
  readonly premoves?: Accessor<boolean> | undefined;
  readonly autoQueen: Accessor<boolean>;
  readonly animation: Accessor<string>;
  readonly boardTheme?: Accessor<string> | undefined;
  readonly pieceSet?: Accessor<string> | undefined;
};

export function useChessBoardLook(): ChessBoardLook {
  return {
    coordinates: chessCoordinates.use(),
    coordinatePlacement: chessCoordinatePlacement.use(),
    lastMove: chessLastMove.use(),
    legalMoves: chessLegalMoves.use(),
    premoves: chessPremoves.use(),
    autoQueen: chessAutoQueen.use(),
    animation: chessAnimation.use(),
    boardTheme: chessBoardTheme.use(),
    pieceSet: chessPieceSet.use(),
  };
}

export const CLASSROOM_LOOK: ChessBoardLook = {
  coordinates: () => chessCoordinates.default,
  coordinatePlacement: () => chessCoordinatePlacement.default,
  lastMove: () => chessLastMove.default,
  legalMoves: () => chessLegalMoves.default,
  premoves: () => chessPremoves.default,
  autoQueen: () => chessAutoQueen.default,
  animation: () => chessAnimation.default,
  boardTheme: () => chessBoardTheme.default,
  pieceSet: () => chessPieceSet.default,
};
