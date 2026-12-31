import {
  GLICKO2_DEFAULT_RATING,
  GLICKO2_DEFAULT_RD,
  GLICKO2_DEFAULT_VOLATILITY,
} from '@platform/glicko2-shared/glicko2-defaults';

const PUZZLE_OPPONENT_RD_DEFAULT = 80;

export const PUZZLE_RATING_LIMITS = {
  min: 400,
  max: 3000,
  minDeviation: 30,
  maxDeviation: GLICKO2_DEFAULT_RD,
  provisionalDeviation: 110,
  volatilityScale: 1_000_000,
  minVolatilityMicros: 1_000,
  maxVolatilityMicros: 500_000,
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
    GLICKO2_DEFAULT_VOLATILITY * PUZZLE_RATING_LIMITS.volatilityScale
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

export function clampInt(value: number, min: number, max: number): number {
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
      PUZZLE_RATING_LIMITS.minVolatilityMicros,
      PUZZLE_RATING_LIMITS.maxVolatilityMicros,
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
