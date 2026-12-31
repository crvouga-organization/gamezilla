import type { Chess, Move as ChessJsMove, Square } from 'chess.js';
import { isSquare } from './squares';
import type { UciMove } from './uci';

export function isCastle(m: ChessJsMove): boolean {
  return m.isKingsideCastle() || m.isQueensideCastle();
}

function castleRookSquare(m: ChessJsMove): string {
  const rank = m.from[1] ?? '';
  return `${m.isKingsideCastle() ? 'h' : 'a'}${rank}`;
}

function squaresOf(move: UciMove): readonly [Square, Square] | null {
  return isSquare(move.from) && isSquare(move.to) ? [move.from, move.to] : null;
}

export function castlingFromRookInput(
  chess: Chess,
  move: UciMove
): UciMove | null {
  const squares = squaresOf(move);
  if (squares === null || move.promotion !== undefined) return null;
  const [from, to] = squares;
  const piece = chess.get(from);
  const target = chess.get(to);
  if (
    piece?.type !== 'k' ||
    target?.type !== 'r' ||
    target.color !== piece.color
  ) {
    return null;
  }
  const castle = chess
    .moves({ square: from, verbose: true })
    .find((m) => isCastle(m) && castleRookSquare(m) === to);
  return castle === undefined ? null : { from: castle.from, to: castle.to };
}

export function castlingRookTargets(
  chess: Chess,
  from: string
): readonly string[] {
  if (!isSquare(from) || chess.get(from)?.type !== 'k') return [];
  return chess
    .moves({ square: from, verbose: true })
    .filter(isCastle)
    .map(castleRookSquare);
}
