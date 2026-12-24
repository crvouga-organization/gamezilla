import { assert } from '@platform/assert-shared/singleton';
import { parseNumberlinkAction } from '@product/numberlink-shared/numberlink-action';
import { numberlinkCatalogPacks } from '@product/numberlink-shared/numberlink-catalog';
import { numberlinkPuzzleContent } from '@product/numberlink-shared/numberlink-puzzle-content';
import { sokobanWarehousePacks } from '@product/sokoban-shared/sokoban-catalog';
import { decodeSokobanBoard } from '@product/sokoban-shared/sokoban-definition';
import {
  applySokobanMove,
  decodeSokobanAction,
  initialSokobanPosition,
  sokobanComplete,
} from '@product/sokoban-shared/sokoban-position';
import type { Validation } from '@product/sokoban-shared/sokoban-types';
export const videoPuzzles = numberlinkCatalogPacks
  .filter((pack) =>
    ['numberlink-garden-plots', 'numberlink-slow-turns'].includes(pack.id)
  )
  .flatMap((pack) => pack.puzzles);
export function numberlinkReplay(puzzle: (typeof videoPuzzles)[number]) {
  const { rules } = numberlinkPuzzleContent;
  const board = puzzle.definition;
  let state = rules.initial(board);
  const paths = puzzle.witness.map((move) => {
    if (!state.accepted) throw Error('Invalid board');
    state = rules.apply(board, state.state, move);
    const action = parseNumberlinkAction(move);
    if (!action) throw Error('Invalid move');
    return action.cells;
  });
  if (!state.accepted || !rules.complete(board, state.state))
    throw Error('Incomplete solution');

  return paths;
}
function value<T>(result: Validation<T>) {
  if (!result.valid) throw Error('Invalid warehouse replay');
  return result.value;
}
export function warehouseReplay(day: number) {
  const puzzles = sokobanWarehousePacks
    .flatMap((p) => p.puzzles)
    .filter((p) => p.witness.length <= 18);
  assert.positiveInteger(
    puzzles.length,
    'warehouse replay requires at least one eligible sokoban puzzle'
  );
  const puzzle = puzzles[day % puzzles.length];
  if (!puzzle) throw Error('No warehouse puzzle');
  const board = value(decodeSokobanBoard(puzzle.definition));
  let state = value(initialSokobanPosition(board));
  const states = [state];
  for (const move of puzzle.witness) {
    state = value(
      applySokobanMove(board, state, value(decodeSokobanAction(move)))
    );
    states.push(state);
  }
  if (!sokobanComplete(board, state)) throw Error('Unsolved warehouse');
  return { board, states, moves: puzzle.witness.length };
}
