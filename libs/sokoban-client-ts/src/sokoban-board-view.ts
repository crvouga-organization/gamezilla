import { walkingRoute } from '@libs/sokoban-shared-ts/sokoban-position';
import type { sokobanReplay } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import {
  type Cell,
  isStandable,
  SOKOBAN_DIRECTIONS,
  type SokobanBoard,
  type SokobanDirection,
  sameCell,
  squareName,
  stepCell,
} from '@libs/sokoban-shared-ts/sokoban-types';

export function cellOf(board: SokobanBoard, index: number): Cell {
  return { x: index % board.width, y: Math.floor(index / board.width) };
}

export type Replay = NonNullable<ReturnType<typeof sokobanReplay>>;
type Frame = ReturnType<Replay['frame']>;

const MAX_PUSHES = 256;
const ORIGINAL_PREVIEW = 32;

function recordedWalk(replay: Replay, start: Frame, length: number) {
  const steps: SokobanDirection[] = [];
  let from = start.board.worker;
  for (let i = 1; i <= Math.min(length, ORIGINAL_PREVIEW); i++) {
    const to = replay.frame(start.moves + i).board.worker;
    const direction = SOKOBAN_DIRECTIONS.find((d) =>
      sameCell(stepCell(from, d), to)
    );
    if (!direction) return null;
    steps.push(direction);
    from = to;
  }
  return steps;
}

function shortcut(replay: Replay, start: Frame, pushMove: number) {
  const length = pushMove - start.moves - 1;
  if (length < 2) return null;
  const board = start.board;
  const a = board.worker;
  const b = replay.frame(pushMove - 1).board.worker;
  if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= length) return null;
  const index = (cell: Cell) => cell.y * board.width + cell.x;
  const crates = new Set(board.crates.map(index));
  const shorter = walkingRoute(
    board.width,
    index(a),
    index(b),
    (i) => isStandable(board.squares[i] ?? null) && !crates.has(i)
  );
  if (!shorter.length && !sameCell(a, b)) return null;
  if (shorter.length >= length) return null;
  const saved = recordedWalk(replay, start, length);
  const push = replay.frame(pushMove).push;
  if (!saved || !push) return null;
  return {
    start: start.moves,
    pushMove,
    push,
    number: start.pushes + 1,
    from: squareName(a),
    to: squareName(b),
    length,
    saved,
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
