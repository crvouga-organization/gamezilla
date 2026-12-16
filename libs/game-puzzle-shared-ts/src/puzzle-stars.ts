export type PuzzleStars = 1 | 2 | 3;

export function solveStars(hintsUsed: number, replay = false): PuzzleStars {
  const deductions = hintsUsed + (replay ? 1 : 0);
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
