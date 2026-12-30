import { assert } from '@platform/assert-shared/singleton';
import {
  GLICKO2_DEFAULT_RATING,
  GLICKO2_DEFAULT_RD,
  GLICKO2_DEFAULT_TAU,
  GLICKO2_DEFAULT_VOLATILITY,
  glicko2Update,
} from '@platform/glicko2-shared/glicko2';

const PUZZLE_VOLATILITY_SCALE = 1_000_000;
const PUZZLE_VOLATILITY_MICROS_MIN = 1_000;
const PUZZLE_VOLATILITY_MICROS_MAX = 500_000;
const PUZZLE_OPPONENT_RD_DEFAULT = 80;

export const PUZZLE_RATING_LIMITS = {
  min: 400,
  max: 3000,
  minDeviation: 30,
  maxDeviation: GLICKO2_DEFAULT_RD,
  provisionalDeviation: 110,
} as const;

export type PuzzleRatingState = {
  readonly rating: number;
  readonly ratingDeviation: number;
  readonly volatilityMicros: number;
};

export const DEFAULT_PUZZLE_RATING_STATE: PuzzleRatingState = {
  rating: GLICKO2_DEFAULT_RATING,
  ratingDeviation: GLICKO2_DEFAULT_RD,
  volatilityMicros: Math.round(
    GLICKO2_DEFAULT_VOLATILITY * PUZZLE_VOLATILITY_SCALE
  ),
};

export const PUZZLE_SCORE_PERMILLE = {
  loss: 0,
  half: 500,
  win: 1000,
} as const;

export type PuzzleScorePermille =
  (typeof PUZZLE_SCORE_PERMILLE)[keyof typeof PUZZLE_SCORE_PERMILLE];

export function isPuzzleScorePermille(
  value: number
): value is PuzzleScorePermille {
  return (
    value === PUZZLE_SCORE_PERMILLE.loss ||
    value === PUZZLE_SCORE_PERMILLE.half ||
    value === PUZZLE_SCORE_PERMILLE.win
  );
}

export function puzzleScorePermille(score: 0 | 0.5 | 1): PuzzleScorePermille {
  if (score === 1) return PUZZLE_SCORE_PERMILLE.win;
  if (score === 0.5) return PUZZLE_SCORE_PERMILLE.half;
  return PUZZLE_SCORE_PERMILLE.loss;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function readRatingField(
  raw: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (
    typeof raw !== 'number' &&
    typeof raw !== 'string' &&
    typeof raw !== 'bigint'
  )
    return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0
    ? clampInt(value, min, max)
    : fallback;
}

export function readPuzzleRatingState(row: {
  readonly rating?: unknown;
  readonly ratingDeviation?: unknown;
  readonly volatilityMicros?: unknown;
}): PuzzleRatingState {
  const { min, max, minDeviation, maxDeviation } = PUZZLE_RATING_LIMITS;
  return {
    rating: readRatingField(
      row.rating,
      min,
      max,
      DEFAULT_PUZZLE_RATING_STATE.rating
    ),
    ratingDeviation: readRatingField(
      row.ratingDeviation,
      minDeviation,
      maxDeviation,
      DEFAULT_PUZZLE_RATING_STATE.ratingDeviation
    ),
    volatilityMicros: readRatingField(
      row.volatilityMicros,
      PUZZLE_VOLATILITY_MICROS_MIN,
      PUZZLE_VOLATILITY_MICROS_MAX,
      DEFAULT_PUZZLE_RATING_STATE.volatilityMicros
    ),
  };
}

export function puzzleOpponentRd(ratingDeviation: unknown): number {
  const { minDeviation, maxDeviation } = PUZZLE_RATING_LIMITS;
  return readRatingField(
    ratingDeviation,
    minDeviation,
    maxDeviation,
    PUZZLE_OPPONENT_RD_DEFAULT
  );
}

export type PuzzleAttemptRatingInput = {
  readonly player: PuzzleRatingState;
  readonly puzzleRating: number;
  readonly puzzleRatingDeviation: number;
  readonly scorePermille: number;
};

function creditedRating(input: PuzzleAttemptRatingInput, next: number): number {
  const rating = clampInt(
    next,
    PUZZLE_RATING_LIMITS.min,
    PUZZLE_RATING_LIMITS.max
  );
  return input.scorePermille === PUZZLE_SCORE_PERMILLE.win
    ? rating
    : Math.min(input.player.rating, rating);
}

export function applyPuzzleAttemptRating(
  input: PuzzleAttemptRatingInput
): PuzzleRatingState {
  assert.ok(isPuzzleScorePermille(input.scorePermille), 'invalid puzzle score');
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
          PUZZLE_RATING_LIMITS.min,
          PUZZLE_RATING_LIMITS.max
        ),
        opponentRd: puzzleOpponentRd(input.puzzleRatingDeviation),
        score: input.scorePermille / PUZZLE_SCORE_PERMILLE.win,
      },
    ],
    {
      tau: GLICKO2_DEFAULT_TAU,
      minRd: PUZZLE_RATING_LIMITS.minDeviation,
      maxRd: PUZZLE_RATING_LIMITS.maxDeviation,
    }
  );
  return {
    rating: creditedRating(input, next.rating),
    ratingDeviation: clampInt(
      next.rd,
      PUZZLE_RATING_LIMITS.minDeviation,
      PUZZLE_RATING_LIMITS.maxDeviation
    ),
    volatilityMicros: clampInt(
      next.volatility * PUZZLE_VOLATILITY_SCALE,
      PUZZLE_VOLATILITY_MICROS_MIN,
      PUZZLE_VOLATILITY_MICROS_MAX
    ),
  };
}

export function isProvisionalPuzzleRating(ratingDeviation: number): boolean {
  if (!Number.isFinite(ratingDeviation) || ratingDeviation <= 0) return true;
  return ratingDeviation >= PUZZLE_RATING_LIMITS.provisionalDeviation;
}

export function formatPuzzleRating(args: {
  readonly rating: number;
  readonly provisional: boolean;
}): string {
  return `${String(Math.round(args.rating))}${args.provisional ? '?' : ''}`;
}
