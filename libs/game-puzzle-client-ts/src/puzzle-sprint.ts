import { judgePuzzleAction } from '@libs/game-puzzle-shared-ts/puzzle-judge';
import {
  type PuzzleGame,
  playPuzzleAction,
} from '@libs/game-puzzle-shared-ts/puzzle-setup';
import { puzzleLineLayout } from '@pkgs/turn-game-shared-ts/game-puzzles';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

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
  if (judged.ends) return 'solved';
  const { line } = judged;
  const step = puzzleLineLayout(game.puzzles).solverStep;
  const idx = puzzle.idx + step;
  if (step === 1) return { ...puzzle, line, idx, position: judged.position };
  const reply = line[puzzle.idx + 1];
  if (reply === undefined) return 'invalid';
  const response = playPuzzleAction(game, judged.position, reply);
  if (!response) return 'invalid';
  if (idx >= line.length) return 'solved';
  return { ...puzzle, line, idx, position: response.played.position };
}

export const SPRINT_MS = 60_000;
export type Outcome = 'solved' | 'wrong' | 'skipped' | 'invalid';
export type SprintAttempt = {
  readonly outcome: Outcome;
  readonly puzzle: SprintPuzzle;
};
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

export function sprintSummary(
  bank: readonly SprintPuzzle[],
  attempts: readonly SprintAttempt[],
  elapsedMs: number | null
): SprintResult {
  const count = (what: Outcome) =>
    attempts.filter((item) => item.outcome === what).length;
  const misses: SprintMiss[] = [];
  const retry: SprintPuzzle[] = [];
  for (const [index, { outcome, puzzle }] of attempts.entries()) {
    if (outcome !== 'wrong' && outcome !== 'skipped') continue;
    misses.push({ number: index + 1, outcome, puzzle });
    const original = bank[index];
    if (original) retry.push(original);
  }
  return {
    elapsedMs,
    expired: elapsedMs === SPRINT_MS,
    completed: attempts.length === bank.length,
    solved: count('solved'),
    wrong: count('wrong'),
    skipped: count('skipped'),
    invalid: count('invalid'),
    misses,
    retry,
  };
}
