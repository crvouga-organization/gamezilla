import {
  chess960Action,
  playedSquares,
} from '@product/chess-board-core-shared/chess960-setup';
import { isSquare } from '@product/chess-board-core-shared/geometry';
import type { Move, Square } from '@product/chess-board-core-shared/types';

const ACTION = /^([a-h][1-8])([a-h][1-8])[qrbn]?$/;

export type ActionSquares = { readonly from: Square; readonly to: Square };

export function boardAction(position: string, move: Move): string {
  return (
    chess960Action(position, move) ??
    move.from + move.to + (move.promotion ?? '')
  );
}

export function actionSquares(
  action: string | null | undefined
): ActionSquares | null {
  const [, from = '', to = ''] = ACTION.exec(action ?? '') ?? [];
  return isSquare(from) && isSquare(to) ? { from, to } : null;
}

export function markedSquares(
  position: string,
  action: string | null | undefined
): ActionSquares | null {
  const squares = actionSquares(action);
  return squares && playedSquares(position, squares.from, squares.to);
}
