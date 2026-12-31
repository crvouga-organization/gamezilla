import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { ratedStartKey } from '@product/game-puzzle-shared/rated-start-key';
import {
  DEFAULT_PUZZLE_RATING_STATE,
  PUZZLE_RATING_LIMITS,
} from '@product/game-puzzle-shared/rating';

export const PUZZLE_RATING_SCALE = {
  start: DEFAULT_PUZZLE_RATING_STATE.rating,
  startDeviation: DEFAULT_PUZZLE_RATING_STATE.ratingDeviation,
  startVolatilityMicros: DEFAULT_PUZZLE_RATING_STATE.volatilityMicros,
  provisionalDeviation: PUZZLE_RATING_LIMITS.provisionalDeviation,
  deviationFloor: PUZZLE_RATING_LIMITS.minDeviation,
} as const;

export function ratedPuzzleStartKey(puzzleId: string, atMs: number): string {
  return ratedStartKey(puzzleId, atMs);
}

export const RATE_PUZZLE_ATTEMPT = ratePuzzleAttemptMutation;
