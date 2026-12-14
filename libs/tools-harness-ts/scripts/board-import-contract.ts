const PUBLIC_BOARD = new Set([
  '@pkgs/chess-board-root-client-ts/position',
  '@pkgs/chess-board-root-client-ts/match',
]);

export function permittedBoardImport(
  path: string,
  typeOnly: boolean,
  name: string
): boolean {
  if (name === '@pkgs/chess-board-core-shared-ts/types') return typeOnly;
  if (name === '@pkgs/chess-board-root-client-ts/testing')
    return /\.(example|stories)\.tsx$/.test(path);
  return PUBLIC_BOARD.has(name);
}
