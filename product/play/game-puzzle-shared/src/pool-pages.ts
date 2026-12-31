export const PUZZLE_POOL_PAGES = 16;

export function puzzlePoolPageCount(namespace: string): number {
  return namespace === '' ? PUZZLE_POOL_PAGES : 1;
}
