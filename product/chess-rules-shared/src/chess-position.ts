import {
  type FenFields,
  fenConsistencyError,
  parseFen,
} from '@platform/chess-rules-shared/fen';
import { Chess } from 'chess.js';

function validClocks(fields: FenFields): boolean {
  return (
    Number.isSafeInteger(fields.fullmoveNumber) &&
    Number.isSafeInteger(fields.halfmoveClock) &&
    (fields.enPassant === '-' || fields.halfmoveClock === 0)
  );
}

export function readChessPosition(position: string): Chess | null {
  const parsed = parseFen(position);
  if (!parsed.ok || position.trim() !== position) return null;
  const { fields } = parsed;
  if (!validClocks(fields) || fenConsistencyError(fields) !== null) return null;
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
