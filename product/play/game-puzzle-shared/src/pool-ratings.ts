import { DEFAULT_PUZZLE_RATING_STATE } from './rating';

export const PUZZLE_RATING_BAND_SIZE = 400;
export const PUZZLE_FEED_BAND_SPREAD = 1;
export const PUZZLE_POOL_RATING_CEILING = 4000;
export const PUZZLE_MIN_POPULARITY = 50;
export const PUZZLE_MIN_PLAYS = 5;

const MAX_BAND = Math.floor(
  PUZZLE_POOL_RATING_CEILING / PUZZLE_RATING_BAND_SIZE
);

function ratingBand(rating: number): number {
  const finite = Number.isFinite(rating)
    ? rating
    : DEFAULT_PUZZLE_RATING_STATE.rating;
  const bounded = Math.max(0, Math.min(finite, PUZZLE_POOL_RATING_CEILING));
  return Math.floor(bounded / PUZZLE_RATING_BAND_SIZE);
}

export function puzzleSyncRatingBands(rating: number): readonly number[] {
  const centerBand = ratingBand(rating);
  const bands: number[] = [];
  for (
    let band = centerBand - PUZZLE_FEED_BAND_SPREAD;
    band <= centerBand + PUZZLE_FEED_BAND_SPREAD;
    band += 1
  ) {
    if (band >= 0 && band <= MAX_BAND) bands.push(band);
  }
  return bands;
}

export type PuzzlePoolRange = {
  readonly ratingMin: number;
  readonly ratingMax: number;
};

export function puzzlePoolRangeForBand(band: number): PuzzlePoolRange {
  const ratingMin = Math.max(0, band) * PUZZLE_RATING_BAND_SIZE;
  return {
    ratingMin: Math.min(ratingMin, PUZZLE_POOL_RATING_CEILING),
    ratingMax: Math.min(
      ratingMin + PUZZLE_RATING_BAND_SIZE - 1,
      PUZZLE_POOL_RATING_CEILING
    ),
  };
}

export function puzzleNearestRating(rating: number): number {
  const range = puzzlePoolRangeForBand(ratingBand(rating));
  return Math.round((range.ratingMin + range.ratingMax) / 2);
}

export function puzzlePoolRangesForRating(
  rating: number
): readonly PuzzlePoolRange[] {
  return puzzleSyncRatingBands(rating).map(puzzlePoolRangeForBand);
}

export function resolveProfilePuzzleRating(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  return DEFAULT_PUZZLE_RATING_STATE.rating;
}
