import { assert } from '@platform/assert-shared/singleton';
import * as z from 'zod';
import { sokobanCorrections } from './sokoban-definition';
import { stepCell } from './sokoban-notation';
import {
  type Cell,
  isStandable,
  refuse,
  SOKOBAN_DIRECTIONS,
  type SokobanBoard,
  type SokobanDirection,
  type SokobanPosition,
  sameCell,
  squareAt,
  type Validation,
} from './sokoban-types';

export const SOKOBAN_MOVE_LIMIT = 1_000_000;
const POSITION_TEXT_LIMIT = 65_536;

const SOKOBAN_ACTIONS: Readonly<Record<SokobanDirection, string>> = {
  up: 'u',
  down: 'd',
  left: 'l',
  right: 'r',
};

const pointSchema = z.tuple([z.number().int(), z.number().int()]);
const positionSchema = z
  .object({
    worker: pointSchema,
    crates: z.array(pointSchema).max(400),
    moves: z.number().int().min(0).max(SOKOBAN_MOVE_LIMIT),
    pushes: z.number().int().min(0).max(SOKOBAN_MOVE_LIMIT),
  })
  .strict();

const UNREADABLE_POSITION = {
  code: 'invalid_position',
  message:
    'This position cannot be read. Restart the puzzle to play it from the start.',
} as const;

export function encodeSokobanAction(direction: SokobanDirection): string {
  return SOKOBAN_ACTIONS[direction];
}

export function decodeSokobanAction(
  text: unknown
): Validation<SokobanDirection> {
  const direction = SOKOBAN_DIRECTIONS.find(
    (entry) => SOKOBAN_ACTIONS[entry] === text
  );
  return direction === undefined
    ? refuse(
        'invalid_action',
        'This move cannot be read. Move the worker up, down, left or right.'
      )
    : { valid: true, value: direction };
}

export function encodeSokobanPosition(position: SokobanPosition): string {
  return JSON.stringify({
    worker: [position.worker.x, position.worker.y],
    crates: position.crates.map((crate) => [crate.x, crate.y]),
    moves: position.moves,
    pushes: position.pushes,
  });
}

export function initialSokobanPosition(
  board: SokobanBoard
): Validation<SokobanPosition> {
  const issues = sokobanCorrections(board);
  if (board.worker === null || issues.length > 0)
    return { valid: false, issues };
  return {
    valid: true,
    value: { worker: board.worker, crates: board.crates, moves: 0, pushes: 0 },
  };
}

function piecesStandApart(
  board: SokobanBoard,
  worker: Cell,
  crates: readonly Cell[]
): boolean {
  const seen = new Set<number>();
  for (const cell of [worker, ...crates]) {
    if (!isStandable(squareAt(board, cell))) return false;
    const index = cell.y * board.width + cell.x;
    if (seen.has(index)) return false;
    seen.add(index);
  }
  return true;
}

function validateSokobanPosition(
  board: SokobanBoard,
  input: unknown
): Validation<SokobanPosition> {
  const parsed = positionSchema.safeParse(input);
  if (!parsed.success) return { valid: false, issues: [UNREADABLE_POSITION] };
  const { moves, pushes } = parsed.data;
  const worker = { x: parsed.data.worker[0], y: parsed.data.worker[1] };
  const crates = parsed.data.crates.map(([x, y]) => ({ x, y }));
  if (
    pushes > moves ||
    crates.length !== board.crates.length ||
    !piecesStandApart(board, worker, crates)
  )
    return { valid: false, issues: [UNREADABLE_POSITION] };
  return { valid: true, value: { worker, crates, moves, pushes } };
}

export function decodeSokobanPosition(
  board: SokobanBoard,
  text: unknown
): Validation<SokobanPosition> {
  if (typeof text !== 'string' || text.length > POSITION_TEXT_LIMIT)
    return { valid: false, issues: [UNREADABLE_POSITION] };
  try {
    return validateSokobanPosition(board, JSON.parse(text));
  } catch {
    return { valid: false, issues: [UNREADABLE_POSITION] };
  }
}

function crateIndexAt(crates: readonly Cell[], cell: Cell): number {
  return crates.findIndex((crate) => sameCell(crate, cell));
}

export function applySokobanMove(
  board: SokobanBoard,
  position: SokobanPosition,
  direction: SokobanDirection
): Validation<SokobanPosition> {
  const ahead = stepCell(position.worker, direction);
  if (!isStandable(squareAt(board, ahead)))
    return refuse('blocked', "The worker's way is blocked.");
  const pushed = crateIndexAt(position.crates, ahead);
  if (pushed !== -1) {
    const beyond = stepCell(ahead, direction);
    if (
      !isStandable(squareAt(board, beyond)) ||
      crateIndexAt(position.crates, beyond) !== -1
    )
      return refuse('crate_blocked', 'That crate cannot move.');
  }
  if (position.moves >= SOKOBAN_MOVE_LIMIT)
    return refuse(
      'move_limit',
      'This attempt has reached its move limit. Restart the puzzle to keep playing.'
    );
  return {
    valid: true,
    value: {
      worker: ahead,
      crates:
        pushed === -1
          ? position.crates
          : position.crates.map((crate, index) =>
              index === pushed ? stepCell(crate, direction) : crate
            ),
      moves: position.moves + 1,
      pushes: position.pushes + (pushed === -1 ? 0 : 1),
    },
  };
}

export function sokobanComplete(
  board: SokobanBoard,
  position: SokobanPosition
): boolean {
  return position.crates.every((crate) => squareAt(board, crate) === 'goal');
}

export function walkingRoute(
  width: number,
  start: number,
  target: number,
  open: (index: number) => boolean
): SokobanDirection[] {
  assert.positiveInteger(width, 'walking route board width must be positive');
  const queue: { at: number; path: SokobanDirection[] }[] = [
    { at: start, path: [] },
  ];
  const visited = new Set([start]);
  for (const { at, path } of queue) {
    if (at === target) return path;
    const cell = { x: at % width, y: Math.floor(at / width) };
    for (const direction of SOKOBAN_DIRECTIONS) {
      const next = stepCell(cell, direction);
      const index = next.y * width + next.x;
      if (next.x < 0 || next.x >= width || visited.has(index) || !open(index))
        continue;
      visited.add(index);
      queue.push({ at: index, path: [...path, direction] });
    }
  }
  return [];
}

type Push = {
  readonly stand: Cell;
  readonly from: Cell;
  readonly to: Cell;
  readonly onGoal: boolean;
  readonly action: string;
};

export type SokobanHint = Push & { readonly walk: number };
export type SokobanGuide = (position: SokobanPosition) => SokobanHint | null;

function crateKey(crates: readonly Cell[]): string {
  return crates
    .map(({ x, y }) => `${x},${y}`)
    .sort()
    .join(';');
}

function reachPush(
  board: SokobanBoard,
  position: SokobanPosition,
  push: Push
): SokobanHint | null {
  if (sameCell(position.worker, push.stand)) return { ...push, walk: 0 };
  const index = (cell: Cell) => cell.y * board.width + cell.x;
  const occupied = new Set(position.crates.map(index));
  const path = walkingRoute(
    board.width,
    index(position.worker),
    index(push.stand),
    (at) => !occupied.has(at) && isStandable(board.squares[at] ?? null)
  );
  const next = path[0];
  return next === undefined
    ? null
    : { ...push, action: encodeSokobanAction(next), walk: path.length };
}

function indexPushes(
  board: SokobanBoard,
  start: SokobanPosition,
  moves: Iterable<string>
) {
  const pushes = new Map<string, Push[]>();
  let position = start;
  for (const action of moves) {
    const direction = decodeSokobanAction(action);
    if (!direction.valid) return null;
    const next = applySokobanMove(board, position, direction.value);
    if (!next.valid) return null;
    if (next.value.pushes > position.pushes) {
      const from = next.value.worker;
      const to = stepCell(from, direction.value);
      const key = crateKey(position.crates);
      const push = {
        stand: position.worker,
        from,
        to,
        onGoal: squareAt(board, to) === 'goal',
        action,
      };
      pushes.set(key, [push, ...(pushes.get(key) ?? [])]);
    }
    position = next.value;
  }
  return sokobanComplete(board, position) ? pushes : null;
}

export function sokobanGuide(
  board: SokobanBoard,
  start: SokobanPosition,
  moves: Iterable<string>
): SokobanGuide | null {
  const pushes = indexPushes(board, start, moves);
  if (!pushes) return null;
  return (position) => {
    if (position.moves >= SOKOBAN_MOVE_LIMIT) return null;
    const options = pushes.get(crateKey(position.crates));
    if (!options) return null;
    for (const push of options) {
      const hint = reachPush(board, position, push);
      if (hint) return hint;
    }
    return null;
  };
}
