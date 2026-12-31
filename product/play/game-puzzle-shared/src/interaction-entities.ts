export const PUZZLE_INTERACTION_KIND = {
  started: 'started',
  moved: 'moved',
  usedHint: 'used-hint',
  solved: 'solved',
  failed: 'failed',
  abandoned: 'abandoned',
} as const;

export type PuzzleInteractionKind =
  (typeof PUZZLE_INTERACTION_KIND)[keyof typeof PUZZLE_INTERACTION_KIND];

export type PuzzleOutcomeKind =
  | typeof PUZZLE_INTERACTION_KIND.solved
  | typeof PUZZLE_INTERACTION_KIND.failed
  | typeof PUZZLE_INTERACTION_KIND.abandoned;

export function isOutcomeKind(
  kind: PuzzleInteractionKind
): kind is PuzzleOutcomeKind {
  return (
    kind === PUZZLE_INTERACTION_KIND.solved ||
    kind === PUZZLE_INTERACTION_KIND.failed ||
    kind === PUZZLE_INTERACTION_KIND.abandoned
  );
}

export type PuzzleInteractionRow = {
  readonly activityOrder?: number | undefined;
  readonly puzzleId: string;
  readonly kind: PuzzleInteractionKind;
  readonly solveIdx: number;
  readonly uci: string | null;
  readonly correct: boolean | null;
  readonly puzzleRating: number;
  readonly at: string;
};
