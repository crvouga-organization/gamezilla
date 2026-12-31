import { parseFen } from '@product/chess-rules-shared/fen';
import { Chess } from 'chess.js';

export function readChessPosition(position: string): Chess | null {
  const parsed = parseFen(position);
  if (!parsed.ok || position.trim() !== position) return null;
  const board = new Chess(position);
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
