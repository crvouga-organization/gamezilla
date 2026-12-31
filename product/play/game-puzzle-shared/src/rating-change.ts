import { assert } from '@platform/assert-shared/singleton';
import { glicko2Update } from '@platform/glicko2-shared/glicko2';
import { GLICKO2_DEFAULT_TAU } from '@platform/glicko2-shared/glicko2-defaults';
import { compareCodeUnit } from './code-unit-compare';
import type { PuzzleInteractionRow } from './interaction-entities';
import { isOutcomeKind, PUZZLE_INTERACTION_KIND } from './interaction-entities';
import {
  clampInt,
  PUZZLE_RATING_MAX,
  PUZZLE_RATING_MIN,
  PUZZLE_RATING_RD_MAX,
  PUZZLE_RATING_RD_MIN,
  PUZZLE_SCORE_PERMILLE,
  PUZZLE_VOLATILITY_MICROS_MAX,
  PUZZLE_VOLATILITY_MICROS_MIN,
  PUZZLE_VOLATILITY_SCALE,
  type PuzzleRatingState,
  puzzleOpponentRd,
} from './rating';
import type { PuzzleRatingEvent } from './rating-event';
import { ratingEventDelta } from './rating-event';

export type PuzzleRatingChange =
  | { readonly kind: 'none' }
  | { readonly kind: 'rated'; readonly delta: number }
  | { readonly kind: 'unrated' };

export function derivePuzzleRatingChange(args: {
  readonly puzzleId: string;
  readonly interactions: readonly PuzzleInteractionRow[];
  readonly ratingEvents: readonly PuzzleRatingEvent[];
}): PuzzleRatingChange {
  const event = args.ratingEvents.find((e) => e.puzzleId === args.puzzleId);
  if (event === undefined) return { kind: 'none' };
  const rows = args.interactions.filter((r) => r.puzzleId === args.puzzleId);
  const starts = rows.filter((r) => r.kind === PUZZLE_INTERACTION_KIND.started);
  let playStart: string | null = null;
  for (const row of starts) {
    if (playStart === null || compareCodeUnit(row.at, playStart) > 0) {
      playStart = row.at;
    }
  }
  if (playStart === null) return rated(event);
  const start = playStart;
  if (compareCodeUnit(event.at, start) < 0) return { kind: 'unrated' };
  const endedBefore = rows.some(
    (r) => isOutcomeKind(r.kind) && compareCodeUnit(r.at, start) <= 0
  );
  return starts.length > 1 && endedBefore ? { kind: 'unrated' } : rated(event);
}

function rated(event: PuzzleRatingEvent): PuzzleRatingChange {
  return { kind: 'rated', delta: ratingEventDelta(event) };
}

export type PuzzleAttemptRatingInput = {
  readonly player: PuzzleRatingState;
  readonly puzzleRating: number;
  readonly puzzleRatingDeviation: number;
  readonly scorePermille: number;
};

function creditedRating(input: PuzzleAttemptRatingInput, next: number): number {
  const rating = clampInt(next, PUZZLE_RATING_MIN, PUZZLE_RATING_MAX);
  return input.scorePermille === PUZZLE_SCORE_PERMILLE.win
    ? rating
    : Math.min(input.player.rating, rating);
}

export function applyPuzzleAttemptRating(
  input: PuzzleAttemptRatingInput
): PuzzleRatingState {
  assert.positive(
    PUZZLE_SCORE_PERMILLE.win,
    'puzzle win score permille must be positive'
  );
  const next = glicko2Update(
    {
      rating: input.player.rating,
      rd: input.player.ratingDeviation,
      volatility: input.player.volatilityMicros / PUZZLE_VOLATILITY_SCALE,
    },
    [
      {
        opponentRating: clampInt(
          input.puzzleRating,
          PUZZLE_RATING_MIN,
          PUZZLE_RATING_MAX
        ),
        opponentRd: puzzleOpponentRd(input.puzzleRatingDeviation),
        score: input.scorePermille / PUZZLE_SCORE_PERMILLE.win,
      },
    ],
    {
      tau: GLICKO2_DEFAULT_TAU,
      minRd: PUZZLE_RATING_RD_MIN,
      maxRd: PUZZLE_RATING_RD_MAX,
    }
  );
  return {
    rating: creditedRating(input, next.rating),
    ratingDeviation: clampInt(
      next.rd,
      PUZZLE_RATING_RD_MIN,
      PUZZLE_RATING_RD_MAX
    ),
    volatilityMicros: clampInt(
      next.volatility * PUZZLE_VOLATILITY_SCALE,
      PUZZLE_VOLATILITY_MICROS_MIN,
      PUZZLE_VOLATILITY_MICROS_MAX
    ),
  };
}
