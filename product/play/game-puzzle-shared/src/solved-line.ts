import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import { advancePuzzleMove, judgePuzzleAction } from './puzzle-judge';
import type { PuzzleGame } from './puzzle-setup';
import { setupPuzzle } from './puzzle-setup';

export function solverActions(
  game: PuzzleGame,
  line: readonly string[]
): readonly string[] {
  const { start, solverStep } = puzzleLineLayout(game.puzzles);
  return line.filter(
    (_, index) => index >= start && (index - start) % solverStep === 0
  );
}

export function actionsSolvePuzzle(args: {
  readonly game: PuzzleGame;
  readonly position: string;
  readonly line: readonly string[];
  readonly actions: readonly string[];
}): boolean {
  const { game, actions } = args;
  const setup = setupPuzzle(game, args.position, args.line);
  if (setup.kind === 'invalid') return false;
  let position = setup.displayPosition;
  let line = args.line;
  let index: number = setup.solveIdx;
  let solved = false;
  for (const action of actions) {
    if (solved) return false;
    const verdict = judgePuzzleAction({
      game,
      position,
      line,
      idx: index,
      solverSide: setup.solverSide,
      action,
    });
    if (verdict.kind !== 'correct') return false;
    const next = advancePuzzleMove(game, index, verdict);
    if (!next) return false;
    line = verdict.line;
    position = next.position;
    index = next.idx;
    solved = next.solved;
  }
  return solved;
}
