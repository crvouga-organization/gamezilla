import { isSquare } from './geometry';
import type { Square } from './types';

/** What a puzzle board says about the squares it marks, to a player who hears it. */
export const PUZZLE_HINT_LABEL = 'Hint: move this piece';

export function puzzleSolutionLabel(from: Square, to: Square): string {
  return `Solution: move from ${from} to ${to}`;
}

export function readPuzzleSolutionLabel(
  label: string
): { readonly from: Square; readonly to: Square } | null {
  const found = /Solution: move from ([a-h][1-8]) to ([a-h][1-8])/.exec(label);
  const from = found?.[1] ?? '';
  const to = found?.[2] ?? '';
  return isSquare(from) && isSquare(to) ? { from, to } : null;
}
