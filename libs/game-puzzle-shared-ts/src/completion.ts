import {
  deriveCurrentPlayCounts,
  deriveCurrentStreak,
  playOutcome,
  sliceCurrentPlay,
} from './derive';
import type {
  PuzzleInteractionRow,
  PuzzleOutcomeKind,
} from './interaction-entities';
import { isOutcomeKind, PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { type PuzzleStars, solveStars } from './puzzle-stars';
import { PUZZLE_RATING_DEFAULT } from './rating';
import type { PuzzleRatingEvent } from './rating-event';

export type PuzzleCompletionOutcome = PuzzleOutcomeKind;

export type PuzzleCompletion = {
  readonly stars?: PuzzleStars | undefined;
  readonly outcome: PuzzleCompletionOutcome;
  readonly ratingBefore: number;
  readonly ratingAfter: number;
  readonly delta: number;
  readonly streak: number;
  readonly puzzleRating: number;
  readonly rated: boolean;
};

function isFirstOutcome(
  interactions: readonly PuzzleInteractionRow[],
  puzzleId: string
): boolean {
  const firstOutcome = interactions.findIndex(
    (row) => row.puzzleId === puzzleId && isOutcomeKind(row.kind)
  );
  const currentStart = interactions.findLastIndex(
    (row) =>
      row.puzzleId === puzzleId && row.kind === PUZZLE_INTERACTION_KIND.started
  );
  return firstOutcome > currentStart;
}

export type PuzzleCompletionInput = {
  readonly interactions: readonly PuzzleInteractionRow[];
  readonly puzzleId: string;
  readonly allInteractions: readonly PuzzleInteractionRow[];
  readonly ratingEvents: readonly PuzzleRatingEvent[];
  readonly profileRating: number;
};

export function derivePuzzleCompletion(
  args: PuzzleCompletionInput
): PuzzleCompletion | null {
  const play = sliceCurrentPlay(args.interactions, args.puzzleId);
  const terminal = playOutcome(play);
  if (terminal === null) return null;

  const event = args.ratingEvents.find((e) => e.puzzleId === args.puzzleId);
  const first = isFirstOutcome(args.interactions, args.puzzleId);
  const rated = event !== undefined && first;
  const rating =
    args.profileRating > 0 ? args.profileRating : PUZZLE_RATING_DEFAULT;
  const streak = deriveCurrentStreak(args.allInteractions);

  const stars =
    terminal.kind === 'solved'
      ? solveStars(
          deriveCurrentPlayCounts(play, args.puzzleId).hintsUsed,
          !first
        )
      : undefined;
  if (!rated) {
    return {
      outcome: terminal.kind,
      stars,
      ratingBefore: rating,
      ratingAfter: rating,
      delta: 0,
      streak,
      puzzleRating: terminal.puzzleRating,
      rated: false,
    };
  }
  return {
    outcome: terminal.kind,
    stars,
    ratingBefore: event.ratingBefore,
    ratingAfter: event.ratingAfter,
    delta: event.ratingAfter - event.ratingBefore,
    streak,
    puzzleRating: terminal.puzzleRating,
    rated: true,
  };
}
