import { present } from '@platform/assert-shared/present';
import {
  chosen,
  nextPick,
  pickBelow,
} from '@product/game-scenarios-harness/draws';
import {
  threadBoardOf,
  threadsOf,
} from '@product/numberlink-harness/drawing-model';
import { isNumberlinkAction } from '@product/numberlink-harness/numberlink-fixtures';
import type {
  Place,
  Thread,
  ThreadBoard,
} from '@product/numberlink-harness/threads';
import {
  brokenRules,
  cellAt,
  describedThreads,
  drawnThrough,
  isFinished,
  placeOf,
} from '@product/numberlink-harness/threads';
import { decodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import type {
  NumberlinkAction as Drawing,
  NumberlinkDefinition,
} from '@product/numberlink-shared/numberlink-types';
import {
  neighbors,
  sameCell,
} from '@product/numberlink-shared/numberlink-types';
import { madeThreads, threadDefinition } from './thread-boards';
import type { Puzzle, PuzzleGuide } from './umpire';
import { refereeFor } from './umpire';

type Sheet = {
  readonly board: ThreadBoard;
  readonly threads: readonly Thread[];
};

const LARGEST = 6;
const SPECIAL = [
  'hex',
  'wrap',
  'holes',
  'bridges',
  'portals',
  'walls',
  'locks',
  'gates',
] as const;

export function readDrawing(action: string): Drawing | null {
  try {
    const drawing: unknown = JSON.parse(action);
    return isNumberlinkAction(drawing) ? drawing : null;
  } catch {
    return null;
  }
}

export function definitionOf(definition: string): NumberlinkDefinition {
  const board = decodeNumberlinkDefinition(definition);
  return present(
    board.valid ? board.value : null,
    `a playable board: ${definition}`
  );
}

function drawn({ board, threads }: Sheet, action: string) {
  const drawing = readDrawing(action);
  if (drawing === null) return { refused: ['invalid_action'] };
  const { pairId, cells } = drawing;
  const refused = brokenRules(board, pairId, cells);
  if (refused.length > 0) return { refused };
  const thread = {
    pair: pairId,
    cells: cells.map((place) => cellAt(board, place)),
  };
  return { board, threads: drawnThrough(threads, thread) };
}

function pathsIn(state: string): readonly Drawing[] | null {
  const saved: unknown = JSON.parse(state);
  const paths: unknown =
    typeof saved === 'object' && saved !== null && 'paths' in saved
      ? saved.paths
      : null;
  return Array.isArray(paths) && paths.every(isNumberlinkAction) ? paths : null;
}

export function threadsIn(
  board: ThreadBoard,
  state: string
): readonly Thread[] {
  return threadsOf(board, pathsIn(state) ?? []);
}

function shown(state: string): string {
  const paths = pathsIn(state);
  if (paths === null) return `unreadable: ${state}`;
  return paths
    .map(({ pairId, cells }) => {
      const places = cells.map(({ x, y }) => `${String(x)},${String(y)}`);
      return `${pairId}: ${places.join(' ')}`;
    })
    .sort()
    .join('; ');
}

function wanderFrom(
  board: NumberlinkDefinition,
  start: Place,
  steps: number,
  pick: number
): readonly Place[] {
  const cells = [start];
  let next = pick;
  for (let step = 0; step < steps; step += 1) {
    const tip = present(cells.at(-1), 'the tip of a path');
    const near = neighbors(board, tip);
    const fresh = near.filter(
      (cell) => !cells.some((earlier) => sameCell(earlier, cell))
    );
    const options = fresh.length === 0 || next % 11 === 0 ? near : fresh;
    if (options.length === 0) return cells;
    const cell = chosen(options, next);
    cells.push(cell);
    next = nextPick(next);
    const ends = board.pairs.some(({ endpoints }) =>
      endpoints.some((end) => sameCell(end, cell))
    );
    if (ends && next % 5 !== 0) return cells;
  }
  return cells;
}

export function strayDrawing(definition: string, pick: number): string {
  const board = definitionOf(definition);
  const kind = nextPick(pick);
  if (kind % 29 === 0) return 'not a drawing';
  const pair = chosen(board.pairs, pick);
  const [a, b] = pair.endpoints;
  const start = kind % 2 === 0 ? a : b;
  const way = nextPick(kind);
  const pairId = way % 31 === 0 ? 'nobody' : pair.id;
  if (way % 9 === 0) return JSON.stringify({ pairId, cells: [] });
  const from =
    way % 13 === 0 ? { x: pickBelow(board.width, way), y: 0 } : start;
  const cells = wanderFrom(board, from, 1 + (way % 7), nextPick(way));
  const jump = way % 17 === 0 ? [{ x: board.width, y: way % 3 }] : [];
  return JSON.stringify({ pairId, cells: [...cells, ...jump] });
}

function made(shape: readonly number[]): Puzzle {
  const { board, solution } = madeThreads(shape, LARGEST);
  return {
    id: 'made-threads',
    definition: threadDefinition(board),
    witness: (solution ?? []).map(({ pair, cells }) =>
      JSON.stringify({
        pairId: pair,
        cells: cells.map((cell) => placeOf(cell, board)),
      })
    ),
  };
}

export const NUMBERLINK_GUIDE: PuzzleGuide = {
  stray: ({ definition }, _state, pick) => strayDrawing(definition, pick),
  made,
  referee: refereeFor<Sheet>({
    basis:
      'product/games/numberlink/specs/draw-paths.feature and complete-and-edit.feature; boards with special cells are left to the general rules',
    open: (definition) => {
      const board = definitionOf(definition);
      const special = SPECIAL.some((key) => {
        const value = board[key];
        return Array.isArray(value) ? value.length > 0 : value !== undefined;
      });
      return special ? null : { board: threadBoardOf(board), threads: [] };
    },
    play: drawn,
    board: ({ board, threads }) => describedThreads(board, threads),
    solved: ({ board, threads }) => isFinished(board, threads),
    shown,
  }),
};
