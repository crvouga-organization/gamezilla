import {
  advancePuzzleMove,
  judgePuzzleAction,
} from '@product/game-puzzle-shared/puzzle-judge';
import type { PuzzleGame } from '@product/game-puzzle-shared/puzzle-setup';
import type { GameSide } from '@platform/turn-game-shared/game-rules';

export type SprintMode = 'timed' | 'survival';
export type RunMode = SprintMode | 'retry' | 'practice';

export type SprintPuzzle = {
  readonly id: string;
  readonly start: string;
  readonly position: string;
  readonly line: readonly string[];
  readonly idx: number;
  readonly solverSide: GameSide;
  readonly themes?: readonly string[];
};

export function sprintMove(
  game: PuzzleGame,
  puzzle: SprintPuzzle,
  action: string
): SprintPuzzle | 'solved' | 'wrong' | 'invalid' {
  const judged = judgePuzzleAction({ game, ...puzzle, action });
  if (judged.kind === 'illegal') return puzzle;
  if (judged.kind === 'wrong') return 'wrong';
  const next = advancePuzzleMove(game, puzzle.idx, judged);
  if (!next) return 'invalid';
  if (next.solved) return 'solved';
  return {
    ...puzzle,
    line: judged.line,
    idx: next.idx,
    position: next.position,
  };
}

export const SPRINT_MS = 60_000;
export type Outcome = 'solved' | 'wrong' | 'skipped' | 'invalid';
export type SprintMiss = {
  readonly number: number;
  readonly outcome: 'wrong' | 'skipped';
  readonly puzzle: SprintPuzzle;
};
export type SprintResult = {
  readonly elapsedMs: number | null;
  readonly completed: boolean;
  readonly expired: boolean;
  readonly solved: number;
  readonly wrong: number;
  readonly skipped: number;
  readonly invalid: number;
  readonly misses: readonly SprintMiss[];
  readonly retry: readonly SprintPuzzle[];
};

export function createSprintScore(bank: readonly SprintPuzzle[]) {
  const counts = { solved: 0, wrong: 0, skipped: 0, invalid: 0 };
  const misses: SprintMiss[] = [];
  const retry: SprintPuzzle[] = [];
  let played = 0;
  function record(puzzle: SprintPuzzle, outcome: Outcome) {
    counts[outcome]++;
    played++;
    if (outcome === 'wrong' || outcome === 'skipped') {
      misses.push({ number: played, outcome, puzzle });
      const original = bank[played - 1];
      if (original) retry.push(original);
    }
    return { solved: counts.solved, number: played + 1, previous: outcome };
  }
  function summary(elapsedMs: number | null): SprintResult {
    return {
      ...counts,
      elapsedMs,
      expired: elapsedMs === SPRINT_MS,
      completed: played === bank.length,
      misses,
      retry,
    };
  }
  return { record, summary };
}
