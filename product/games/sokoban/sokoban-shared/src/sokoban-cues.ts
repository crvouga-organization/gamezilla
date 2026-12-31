import type {
  GameCueTransition,
  TableCue,
} from '@platform/turn-game-shared/game-cue';
import {
  createDeadlockAnalyzer,
  type SokobanDeadlockReport,
} from '@product/sokoban-mechanics-shared/sokoban-deadlock';
import { validateSokobanDefinition } from './sokoban-definition';
import { squareName, stepCell } from './sokoban-notation';
import {
  applySokobanMove,
  decodeSokobanPosition,
  encodeSokobanPosition,
} from './sokoban-position';
import {
  SOKOBAN_DIRECTIONS,
  type SokobanBoard,
  type SokobanPosition,
  sameCell,
  squareAt,
} from './sokoban-types';

function cratesHome(board: SokobanBoard, position: SokobanPosition): number {
  return position.crates.filter((crate) => squareAt(board, crate) === 'goal')
    .length;
}

export function sokobanCues(
  transition: GameCueTransition
): readonly TableCue[] {
  const { before, after, definition } = transition;
  if (before === null || definition === undefined) return [];
  const board = validateSokobanDefinition(definition);
  if (!board.valid) return [];
  const from = decodeSokobanPosition(board.value, before);
  const to = decodeSokobanPosition(board.value, after);
  if (!from.valid || !to.valid || to.value.moves !== from.value.moves + 1)
    return [];
  if (to.value.pushes === from.value.pushes) return ['move'];
  return cratesHome(board.value, to.value) > cratesHome(board.value, from.value)
    ? ['crate-home']
    : ['push'];
}

export type SokobanDeadlockReview = {
  readonly analyze: ReturnType<typeof createDeadlockAnalyzer>;
  readonly board: SokobanBoard;
  readonly position: SokobanPosition;
  readonly report: SokobanDeadlockReport;
  readonly push: { move: number; from: string; to: string } | null;
};

function verifiedStep(
  board: SokobanBoard,
  before: SokobanPosition,
  after: SokobanPosition
) {
  if (before.moves + 1 !== after.moves) return null;
  const direction = SOKOBAN_DIRECTIONS.find((dir) =>
    sameCell(stepCell(before.worker, dir), after.worker)
  );
  if (!direction) return null;
  const next = applySokobanMove(board, before, direction);
  return next.valid &&
    encodeSokobanPosition(next.value) === encodeSokobanPosition(after)
    ? direction
    : null;
}

function pushToUndo(
  previous: SokobanDeadlockReview,
  position: SokobanPosition
): SokobanDeadlockReview['push'] {
  const { board, position: before, push } = previous;
  if (position.moves < before.moves) {
    return push &&
      position.moves >= push.move &&
      verifiedStep(board, position, before)
      ? push
      : null;
  }
  const direction = verifiedStep(board, before, position);
  if (!direction) return null;
  if (previous.report.deadlocked) return push;
  if (position.pushes === before.pushes) return null;
  return {
    move: position.moves,
    from: squareName(position.worker),
    to: squareName(stepCell(position.worker, direction)),
  };
}

export function reviewSokobanDeadlock(
  board: SokobanBoard,
  position: SokobanPosition,
  previous?: SokobanDeadlockReview
): SokobanDeadlockReview {
  const last = previous?.board === board ? previous : undefined;
  const analyze = last?.analyze ?? createDeadlockAnalyzer(board);
  const report =
    last &&
    last.position.crates.length === position.crates.length &&
    last.position.crates.every((crate, index) => {
      const current = position.crates[index];
      return current && sameCell(crate, current);
    })
      ? last.report
      : analyze(position);
  return {
    board,
    position,
    analyze,
    report,
    push: last && report.deadlocked ? pushToUndo(last, position) : null,
  };
}
