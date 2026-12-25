import { isSquare } from '@product/chess-board-core-shared/geometry';
import type { Square } from '@product/chess-board-core-shared/types';
import { parseUci } from '@product/chess-rules-shared/uci';

export function chessPuzzleLastMove(
  action: string | null | undefined
): { readonly from: Square; readonly to: Square } | null {
  if (action === null || action === undefined) return null;
  const move = parseUci(action);
  if (move === null || !isSquare(move.from) || !isSquare(move.to)) return null;
  return { from: move.from, to: move.to };
}
