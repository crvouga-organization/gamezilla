import { ACTION } from '@product/permissions-shared/permission-catalog';

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function ratedStartKeyPrefix(puzzleId: string): string {
  return `${ACTION.puzzleRatedSolve}:${puzzleId}:`;
}

export function ratedStartKey(puzzleId: string, atMs: number): string {
  return `${ratedStartKeyPrefix(puzzleId)}${utcDay(atMs)}`;
}
