import { assert } from '@platform/assert-shared/singleton';
import { glicko2Update } from '@platform/glicko2-shared/glicko2';
import { GLICKO2_DEFAULT_TAU } from '@platform/glicko2-shared/glicko2-defaults';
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
