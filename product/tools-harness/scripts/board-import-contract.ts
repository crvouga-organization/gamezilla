const PUBLIC_BOARD = new Set([
  '@platform/chess-board-client/position',
  '@platform/chess-board-client/match',
]);

export function permittedBoardImport(
  path: string,
  typeOnly: boolean,
  name: string
): boolean {
  if (name === '@platform/chess-board-core-shared/types') return typeOnly;
  if (name === '@platform/chess-board-client/testing')
    return /\.(example|stories)\.tsx$/.test(path);
  return PUBLIC_BOARD.has(name);
}
