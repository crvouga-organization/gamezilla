import { moveUci } from '@product/chess-companion-shared/engine-move-code';
import { engineLegalMoves } from '@product/chess-companion-shared/engine-moves';
import { EnginePosition } from '@product/chess-companion-shared/engine-position';
import { isChess960 } from '@product/chess-rules-shared/chess960-position';
import type { Chess } from 'chess.js';
import { playablePosition, readChessPosition } from './chess-position';

/** Every action the rules accept in a position, none once the position ends the game. */
export function chessActions(position: string): readonly string[] {
  const board = playablePosition(position);
  if (!board) return [];
  if (isChess960(position))
    return engineLegalMoves(new EnginePosition(position)).map(moveUci);
  return board
    .moves({ verbose: true })
    .map((m) => m.from + m.to + (m.promotion ?? ''));
}

/** Castling can be the only move left, and a Chess960 board does not know of it. */
export function chessStalemate(board: Chess, position: string): boolean {
  return (
    board.isStalemate() &&
    !(isChess960(position) && chessActions(position).length > 0)
  );
}

export function chessGameOver(position: string): boolean {
  const board = readChessPosition(position);
  if (board === null) return true;
  return isChess960(position)
    ? chessActions(position).length === 0
    : board.isGameOver();
}
