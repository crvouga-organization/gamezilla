import { findNumberlinkSolution } from './numberlink-solver-fast';
import { createSearch, searchPairs } from './numberlink-solver-search';
import {
  type NumberlinkDefinition,
  type NumberlinkPath,
  type NumberlinkState,
  sameCell,
} from './numberlink-types';

function continues(path: NumberlinkPath, drawn: NumberlinkPath): boolean {
  const cells = path.cells;
  const matches = (reverse: boolean) =>
    drawn.cells.every((cell, index) => {
      const at = cells[reverse ? cells.length - 1 - index : index];
      return at !== undefined && sameCell(at, cell);
    });
  return matches(false) || matches(true);
}

function followDrawing(
  board: NumberlinkDefinition,
  progress: NumberlinkState,
  acceptsPath: (path: NumberlinkPath) => boolean,
  budget: number
): readonly NumberlinkPath[] | undefined {
  const quick = findNumberlinkSolution(board, budget, progress);
  if (quick) return quick.paths;
  const search = { ...createSearch(board, budget, 1), acceptsPath };
  searchPairs(search, []);
  return search.solutions[0]?.paths;
}

export function nextNumberlinkPath(
  board: NumberlinkDefinition,
  progress: NumberlinkState,
  witness: readonly NumberlinkPath[],
  budget: number
): NumberlinkPath | undefined {
  const drawing = new Map(progress.paths.map((path) => [path.pairId, path]));
  const accepts = (path: NumberlinkPath) => {
    const drawn = drawing.get(path.pairId);
    return !drawn || continues(path, drawn);
  };
  const paths = witness.every(accepts)
    ? witness
    : (followDrawing(board, progress, accepts, budget) ?? witness);
  return paths.find((path) => {
    const drawn = drawing.get(path.pairId);
    return (
      !drawn ||
      drawn.cells.length !== path.cells.length ||
      !continues(path, drawn)
    );
  });
}
