import { formatNotationCell } from '@libs/numberlink-shared-ts/numberlink-notation-records';
import { connectedPairs } from '@libs/numberlink-shared-ts/numberlink-state';
import {
  hasCell,
  openEdge,
  reserved,
} from '@libs/numberlink-shared-ts/numberlink-terrain';
import {
  cellKey,
  type NumberlinkDefinition,
  type NumberlinkState,
  neighbors,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export function trappedSpace(
  board: NumberlinkDefinition,
  state: NumberlinkState
) {
  assert.positiveInteger(
    board.width,
    'numberlink board width must be a positive integer'
  );
  if (board.coverage !== 'all') return null;
  const joined = new Set(connectedPairs(board, state));
  const fixed = new Set<string>();
  const taken = new Set(
    board.pairs.flatMap((pair) => pair.endpoints.map(cellKey))
  );
  for (const path of state.paths) {
    path.cells.forEach((cell, index) => {
      taken.add(cellKey(cell));
      if (!joined.has(path.pairId) && index === path.cells.length - 1) return;
      if (!hasCell(board.bridges, cell)) fixed.add(cellKey(cell));
    });
  }
  for (let i = 0; i < board.width * board.height; i++) {
    const cell = { x: i % board.width, y: Math.floor(i / board.width) };
    if (taken.has(cellKey(cell)) || reserved(board, cell)) continue;
    const edges = neighbors(board, cell).filter((next) =>
      openEdge(board, cell, next)
    );
    const available = edges.filter((next) => !fixed.has(cellKey(next)));
    if (edges.length >= 2 && available.length < 2)
      return formatNotationCell(cell);
  }
  return null;
}
