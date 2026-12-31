import {
  isChess960,
  parseChess960,
  standardFen,
} from '@product/chess-rules-shared/chess960-position';
import { parseFen } from '@product/chess-rules-shared/fen';
import { Chess } from 'chess.js';

function isReadable(position: string): boolean {
  if (isChess960(position)) return parseChess960(position) !== null;
  return parseFen(position).ok && position.trim() === position;
}

export function readChessPosition(position: string): Chess | null {
  if (!isReadable(position)) return null;
  const board = new Chess(standardFen(position));
  const [otherKing] = board.findPiece({
    type: 'k',
    color: board.turn() === 'w' ? 'b' : 'w',
  });
  if (otherKing === undefined || board.isAttacked(otherKing, board.turn()))
    return null;
  return board;
}

export function playablePosition(position: string): Chess | null {
  const board = readChessPosition(position);
  if (!board || board.isDrawByFiftyMoves() || board.isInsufficientMaterial())
    return null;
  return board;
}
