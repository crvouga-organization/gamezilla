const PUBLIC_BOARD = new Set([
  '@product/chess-board-client/position',
  '@product/chess-board-client/match',
]);

export function permittedBoardImport(
  path: string,
  typeOnly: boolean,
  name: string
): boolean {
  if (name === '@product/chess-board-core-shared/types') return typeOnly;
  if (name === '@product/chess-board-client/testing')
    return /\.(example|stories)\.tsx$/.test(path);
  return PUBLIC_BOARD.has(name);
}
