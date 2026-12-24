import { chosen } from '@product/game-scenarios-harness/draws';
import {
  sokobanBoardRows,
  validateSokobanDefinition,
} from '@product/sokoban-shared/sokoban-definition';
import { present } from '@platform/assert-shared/present';
import type { Puzzle, PuzzleGuide } from './umpire';
import { refereeFor } from './umpire';
import type { Warehouse } from './warehouse';
import { isStored, isWay, placeName, step, warehouseOf } from './warehouse';
import { madeWarehouse } from './warehouse-boards';

type SavedPlace = readonly [number, number];

type Game = {
  readonly warehouse: Warehouse;
  readonly moves: number;
  readonly pushes: number;
};

const ACTIONS = ['u', 'd', 'l', 'r', 'u', 'd', 'l', 'r', 'u', 'd', 'l', 'x'];

function described(
  worker: string,
  crates: readonly string[],
  moves: unknown,
  pushes: unknown
): string {
  return `worker ${worker}, crates ${[...crates].sort().join(' ')}, ${String(moves)} moves, ${String(pushes)} pushes`;
}

function boardText({ warehouse, moves, pushes }: Game): string {
  const { width, worker, crates } = warehouse;
  return described(
    placeName(worker, width),
    crates.map((at) => placeName(at, width)),
    moves,
    pushes
  );
}

function moved({ warehouse, moves, pushes }: Game, action: string) {
  if (!isWay(action)) return { refused: ['invalid_action'] };
  const after = step(warehouse, action);
  return typeof after === 'string'
    ? { refused: [after] }
    : {
        warehouse: after.warehouse,
        moves: moves + 1,
        pushes: pushes + Number(after.pushed),
      };
}

function isPlace(value: unknown): value is SavedPlace {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((part) => typeof part === 'number')
  );
}

function shown(state: string): string {
  const saved: unknown = JSON.parse(state);
  if (
    typeof saved !== 'object' ||
    saved === null ||
    !('worker' in saved && 'crates' in saved) ||
    !('moves' in saved && 'pushes' in saved) ||
    !isPlace(saved.worker) ||
    !Array.isArray(saved.crates)
  )
    return `unreadable: ${state}`;
  return described(
    saved.worker.join(','),
    saved.crates.filter(isPlace).map((place) => place.join(',')),
    saved.moves,
    saved.pushes
  );
}

function rowsOf(definition: string): readonly string[] {
  const board = validateSokobanDefinition(definition);
  return sokobanBoardRows(
    present(board.valid ? board.value : null, `a playable board: ${definition}`)
  );
}

export function sokobanDefinition(rows: readonly string[]): string {
  return JSON.stringify({ format: 1, rows });
}

function made(shape: readonly number[]): Puzzle {
  const { rows, solution } = madeWarehouse(shape);
  return {
    id: 'made-warehouse',
    definition: sokobanDefinition(rows),
    witness: [...(solution ?? '')],
  };
}

export const SOKOBAN_GUIDE: PuzzleGuide = {
  stray: (_puzzle, _state, pick) => chosen(ACTIONS, pick),
  made,
  referee: refereeFor<Game>({
    basis:
      'product/games/sokoban/specs/move-and-push.feature, complete-puzzles.feature and undo-and-redo-moves.feature',
    open: (definition) => ({
      warehouse: warehouseOf(rowsOf(definition)),
      moves: 0,
      pushes: 0,
    }),
    play: moved,
    board: boardText,
    solved: ({ warehouse }) => isStored(warehouse),
    shown,
  }),
};
