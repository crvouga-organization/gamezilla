import type { PuzzleChallengeEntry } from './puzzle-challenge';
import { retryPuzzles } from './puzzle-challenge-misses';
import type { PuzzleChallengeRun } from './use-puzzle-challenge-history';

type ThemePractice = {
  theme: string;
  runs: number;
  misses: number;
  puzzles: readonly PuzzleChallengeEntry[];
};

function sameExercises(
  a: readonly PuzzleChallengeEntry[],
  b: readonly PuzzleChallengeEntry[]
) {
  return a.length === b.length && a.every((puzzle, i) => puzzle === b[i]);
}

export function recurringThemes(
  runs: readonly PuzzleChallengeRun[],
  available: ReadonlyMap<string, PuzzleChallengeEntry>,
  choices: readonly string[]
): readonly ThemePractice[] {
  const byRun = runs.map((run) => retryPuzzles(run, available));
  const missed = new Set(byRun.flat());
  if (byRun.length < 2 || missed.size < 2) return [];
  const bank = [...available.values()];
  const options: ThemePractice[] = [];
  for (const theme of choices) {
    const matches = (puzzle: PuzzleChallengeEntry) =>
      puzzle.themes?.includes(theme);
    const count = byRun.filter((run) => run.some(matches)).length;
    if (count < 2) continue;
    const exercises = bank.filter(matches);
    const review = exercises.filter((puzzle) => missed.has(puzzle));
    if (review.length < 2) continue;
    const extra = exercises.filter((puzzle) => !missed.has(puzzle));
    const puzzles = [...review, ...extra];
    if (options.some((option) => sameExercises(option.puzzles, puzzles)))
      continue;
    options.push({ theme, runs: count, misses: review.length, puzzles });
  }
  options.sort((a, b) => b.misses - a.misses || b.runs - a.runs);
  return options.slice(0, 3);
}
