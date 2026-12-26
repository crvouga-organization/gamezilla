import type { PuzzleMoveTarget } from '@platform/turn-game-shared/game-puzzle-packs';

export type PuzzleStars = 1 | 2 | 3;

export function twoStarMoveLimit(optimalMoves: number): number {
  return Math.max(optimalMoves + 2, Math.ceil(optimalMoves * 1.25));
}

export function moveStarDeductions(target: PuzzleMoveTarget): 0 | 1 | 2 {
  if (target.moves <= target.optimalMoves) return 0;
  return target.moves <= twoStarMoveLimit(target.optimalMoves) ? 1 : 2;
}

export function solveStars(
  hintsUsed: number,
  replay = false,
  moveTarget?: PuzzleMoveTarget | null
): PuzzleStars {
  const deductions =
    hintsUsed +
    (replay ? 1 : 0) +
    (moveTarget ? moveStarDeductions(moveTarget) : 0);
  return deductions === 0 ? 3 : deductions === 1 ? 2 : 1;
}

export function savedStars(statistics: string): PuzzleStars | undefined {
  try {
    const values: unknown = JSON.parse(statistics);
    if (!values || typeof values !== 'object' || !('stars' in values)) return;
    const stars = values.stars;
    return stars === 1 || stars === 2 || stars === 3 ? stars : undefined;
  } catch {
    return undefined;
  }
}
