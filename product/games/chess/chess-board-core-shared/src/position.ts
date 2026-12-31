import { standardFen } from '@product/chess-rules-shared/chess960-position';
import { parseFen } from '@product/chess-rules-shared/fen';
import { Chess } from 'chess.js';
import { indexFromSquare, squareFromCoordinates } from './geometry';
import type { Piece, PieceCode, PieceColor, Position } from './types';

export function pieceCode(color: PieceColor, type: string): PieceCode | null {
  if (
    type !== 'p' &&
    type !== 'n' &&
    type !== 'b' &&
    type !== 'r' &&
    type !== 'q' &&
    type !== 'k'
  ) {
    return null;
  }
  return `${color}${type}`;
}

export function isWaitingForTurn(
  fen: string,
  player: 'white' | 'black'
): boolean {
  const position = parseFen(standardFen(fen));
  return (
    position.ok &&
    position.fields.sideToMove === (player === 'white' ? 'b' : 'w')
  );
}

export function boardOf(position: string): Chess {
  return new Chess(standardFen(position));
}

type ChessJsPiece = {
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  color: 'w' | 'b';
};

function pieceFromChessJs(p: ChessJsPiece | null): Piece | null {
  if (p === null) return null;
  return { color: p.color, type: p.type };
}

export function positionFromChess(chess: Chess): Position {
  const board = chess.board();
  const out: (Piece | null)[] = Array.from({ length: 64 }, () => null);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row]?.[col] ?? null;
      const square = squareFromCoordinates(col, 7 - row);
      out[indexFromSquare(square)] = pieceFromChessJs(piece);
    }
  }
  return out;
}

export function pieceEq(a: Piece | null, b: Piece | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.color === b.color && a.type === b.type;
}

function positionKey(pos: Position): string {
  let s = '';
  for (let i = 0; i < 64; i++) {
    const p = pos[i];
    s += p ? `${p.color}${p.type}` : '-';
  }
  return s;
}

export function positionsEqual(a: Position, b: Position): boolean {
  return positionKey(a) === positionKey(b);
}
