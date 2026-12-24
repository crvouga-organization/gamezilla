import { sideToMoveOf } from '@product/chess-rules-shared/fen';
import { playUci } from '@product/chess-rules-shared/moves';
import { formatUci } from '@product/chess-rules-shared/uci';
import type { Chess } from 'chess.js';
import type { BoardOrientation, Move } from './types';

export function uciFromMove(
  m: Pick<Move, 'from' | 'to' | 'promotion'>
): string {
  return formatUci(m);
}

export function boardOrientationFromFen(fen: string): BoardOrientation {
  return sideToMoveOf(fen) === 'b' ? 'black' : 'white';
}

export function applyUci(chess: Chess, uci: string): boolean {
  return playUci(chess, uci) !== null;
}
