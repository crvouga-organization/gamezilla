import {
  isChess960,
  parseChess960,
  standardFen,
} from '@product/chess-rules-shared/chess960-position';
import {
  type FenFields,
  fenConsistencyError,
  parseFen,
} from '@product/chess-rules-shared/fen';
import { Chess } from 'chess.js';

function validClocks(fields: FenFields): boolean {
  return (
    Number.isSafeInteger(fields.fullmoveNumber) &&
    Number.isSafeInteger(fields.halfmoveClock) &&
    (fields.enPassant === '-' || fields.halfmoveClock === 0)
  );
}

function standardFields(position: string): FenFields | null {
  const parsed = parseFen(position);
  if (!parsed.ok || position.trim() !== position) return null;
  return fenConsistencyError(parsed.fields) === null ? parsed.fields : null;
}

/**
 * The board of a valid standard or Chess960 position. A Chess960 board does not
 * know the position's castling moves, so ask `EnginePosition` for its moves.
 */
export function readChessPosition(position: string): Chess | null {
  const fields = isChess960(position)
    ? parseChess960(position)
    : standardFields(position);
  if (fields === null || !validClocks(fields)) return null;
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
