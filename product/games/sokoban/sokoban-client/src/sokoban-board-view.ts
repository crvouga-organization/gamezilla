import { assert } from '@platform/assert-shared/singleton';
import { squareName } from '@product/sokoban-shared/sokoban-notation';
import {
  applySokobanMove,
  decodeSokobanAction,
  walkingRoute,
} from '@product/sokoban-shared/sokoban-position';
import type { sokobanReplay } from '@product/sokoban-shared/sokoban-puzzle-packs';
import {
  type Cell,
  isStandable,
  type SokobanBoard,
  type SokobanPosition,
  sameCell,
} from '@product/sokoban-shared/sokoban-types';

export function cellOf(board: SokobanBoard, index: number): Cell {
  assert.positiveInteger(
    board.width,
    'sokoban board width must be a positive integer'
  );
  return { x: index % board.width, y: Math.floor(index / board.width) };
}

export type Replay = NonNullable<ReturnType<typeof sokobanReplay>>;
type Frame = ReturnType<Replay['frame']>;

const MAX_PUSHES = 256;
const ORIGINAL_PREVIEW = 32;

function walkTo(board: Frame['board'], stand: Cell) {
  const index = (cell: Cell) => cell.y * board.width + cell.x;
  const crates = new Set(board.crates.map(index));
  return walkingRoute(
    board.width,
    index(board.worker),
    index(stand),
    (i) => isStandable(board.squares[i] ?? null) && !crates.has(i)
  );
}

export function pushPractice(replay: Replay, step: number) {
  if (!Number.isInteger(step) || step <= 0 || step > replay.moves) return null;
  const target = replay.frame(step);
  if (!target.push) return null;
  const start = replay.frame(target.previousPush ?? 0);
  const stand = replay.frame(step - 1).board.worker;
  const { board } = start;
  const initial: SokobanPosition = {
    worker: board.worker,
    crates: board.crates,
    moves: 0,
    pushes: 0,
  };
  return {
    board,
    initial,
    push: target.push,
    saved: step - start.moves,
    shortest: walkTo(board, stand).length + 1,
    move(position: SokobanPosition, action: string) {
      if (position.pushes !== 0) return null;
      const direction = decodeSokobanAction(action);
      if (!direction.valid) return null;
      const moved = applySokobanMove(board, position, direction.value);
      if (!moved.valid) return null;
      const next = moved.value;
      if (next.pushes === 0) return { kind: 'walk', position: next } as const;
      if (
        !sameCell(position.worker, stand) ||
        !sameCell(next.worker, target.board.worker)
      ) {
        return { kind: 'other', position } as const;
      }
      return { kind: 'complete', position: next } as const;
    },
  };
}

function shortcut(replay: Replay, start: Frame, pushMove: number) {
  const length = pushMove - start.moves - 1;
  if (length < 2) return null;
  const board = start.board;
  const a = board.worker;
  const b = replay.frame(pushMove - 1).board.worker;
  if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= length) return null;
  const shorter = walkTo(board, b);
  if (!shorter.length && !sameCell(a, b)) return null;
  if (shorter.length >= length) return null;
  const push = replay.frame(pushMove).push;
  if (!push) return null;
  return {
    start: start.moves,
    pushMove,
    push,
    number: start.pushes + 1,
    from: squareName(a),
    to: squareName(b),
    length,
    saved: replay.directions.slice(
      start.moves,
      start.moves + Math.min(length, ORIGINAL_PREVIEW)
    ),
    shorter,
    difference: length - shorter.length,
  };
}

export function shorterWalk(replay: Replay) {
  let start = replay.frame(0);
  for (let n = 0; n < Math.min(replay.pushes, MAX_PUSHES); n++) {
    const pushMove = start.nextPush;
    if (pushMove === undefined) return null;
    const found = shortcut(replay, start, pushMove);
    if (found) return found;
    start = replay.frame(pushMove);
  }
  return null;
}
