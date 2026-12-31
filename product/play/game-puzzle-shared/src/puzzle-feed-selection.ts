import { assert } from '@platform/assert-shared/singleton';
import type { PuzzleFeedConfig } from './puzzle-feed-config';
import { DEFAULT_PUZZLE_RATING_STATE, PUZZLE_RATING_LIMITS } from './rating';

export function puzzleFeedHasNarrowingFilters(
  config: PuzzleFeedConfig
): boolean {
  return config.historyFilter !== 'any' || config.themes.length > 0;
}

export function widenPuzzleFeedConfig(
  config: PuzzleFeedConfig
): PuzzleFeedConfig {
  return { ...config, historyFilter: 'any', themes: [] };
}

const PUZZLE_WINDOW_HALF_MIN = 100;
const PUZZLE_WINDOW_HALF_MAX = 200;

export function puzzleSelectionHalfWindow(ratingDeviation: number): number {
  if (!Number.isFinite(ratingDeviation)) return PUZZLE_WINDOW_HALF_MAX;
  const span =
    DEFAULT_PUZZLE_RATING_STATE.ratingDeviation -
    PUZZLE_RATING_LIMITS.minDeviation;
  assert.positive(span, 'puzzle rating deviation span must be positive');
  const over = Math.min(
    Math.max(ratingDeviation - PUZZLE_RATING_LIMITS.minDeviation, 0),
    span
  );
  return Math.round(
    PUZZLE_WINDOW_HALF_MIN +
      (PUZZLE_WINDOW_HALF_MAX - PUZZLE_WINDOW_HALF_MIN) * (over / span)
  );
}

export const PUZZLE_CANDIDATE_LIMIT = 50;
const PUZZLE_CANDIDATE_MAX_OFFSET = 150;

function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export type PuzzleCandidateRow = {
  readonly id: string;
  readonly rating: number;
};

export type PuzzleExhaustedCandidateRow = PuzzleCandidateRow & {
  readonly last_at: string | null;
};

export function capPuzzleCandidateOffset(
  pickOffset: number,
  catalogSize = Number.MAX_SAFE_INTEGER
): number {
  if (!Number.isSafeInteger(pickOffset) || !Number.isSafeInteger(catalogSize))
    return 0;
  return Math.max(
    0,
    Math.min(
      pickOffset,
      PUZZLE_CANDIDATE_MAX_OFFSET,
      catalogSize - PUZZLE_CANDIDATE_LIMIT
    )
  );
}

const PUZZLE_PICK_VARIETY = 10;

function nearestPuzzles(
  rows: readonly PuzzleCandidateRow[],
  rating: number
): readonly PuzzleCandidateRow[] {
  return [...rows]
    .sort((a, b) => Math.abs(a.rating - rating) - Math.abs(b.rating - rating))
    .slice(0, PUZZLE_PICK_VARIETY);
}

export function pickPuzzleIdFromPool(args: {
  rows: readonly PuzzleCandidateRow[];
  rating: number;
  preferredBand: number;
  seed: string;
}): string | null {
  const { rows, rating, preferredBand, seed } = args;
  if (rows.length === 0) return null;
  const inBand = rows.filter(
    (r) => Math.abs(r.rating - rating) <= preferredBand
  );
  const pool =
    inBand.length >= PUZZLE_PICK_VARIETY
      ? inBand
      : nearestPuzzles(rows, rating);
  assert.positiveInteger(
    pool.length,
    'puzzle candidate pool must be non-empty'
  );
  const idx = hashSeed(seed) % pool.length;
  return pool[idx]?.id ?? null;
}

const PUZZLE_PREFERRED_BAND = 50;

export type PuzzleCandidateQueryResult = {
  readonly rows: readonly PuzzleCandidateRow[];
  readonly isLoading: boolean;
};

export function resolvePuzzlePickOffset(
  seed: string,
  catalogSize: number
): number {
  const rawOffset = hashSeed(seed) % (PUZZLE_CANDIDATE_MAX_OFFSET + 1);
  return capPuzzleCandidateOffset(rawOffset, catalogSize);
}

export function selectPuzzleCandidates(
  banded: PuzzleCandidateQueryResult,
  fallback: PuzzleCandidateQueryResult
): PuzzleCandidateQueryResult {
  if (banded.rows.length > 0) return banded;
  return fallback;
}

export type PuzzlePickSource = 'unseen' | 'widened' | 'exhausted';

export type PuzzlePick = {
  readonly puzzleId: string | null;
  readonly source: PuzzlePickSource | null;
};

export function pickNextPuzzle(args: {
  readonly banded: PuzzleCandidateQueryResult;
  readonly fallback: PuzzleCandidateQueryResult;
  readonly exhausted: readonly PuzzleExhaustedCandidateRow[];
  readonly rating: number;
  readonly seed: string;
  readonly servesPlayed?: boolean;
}): PuzzlePick {
  const { rating, seed } = args;
  if (args.banded.rows.length > 0) {
    return {
      puzzleId: pickPuzzleIdFromPool({
        rows: args.banded.rows,
        rating,
        preferredBand: PUZZLE_PREFERRED_BAND,
        seed,
      }),
      source: 'unseen',
    };
  }
  if (args.servesPlayed === true && args.fallback.rows.length > 0) {
    return {
      puzzleId: pickPuzzleIdFromPool({
        rows: args.fallback.rows,
        rating,
        preferredBand: 0,
        seed,
      }),
      source: 'widened',
    };
  }
  const nearest = args.fallback.rows[0];
  if (nearest !== undefined) return { puzzleId: nearest.id, source: 'widened' };
  const oldest = args.exhausted[0];
  if (oldest !== undefined) return { puzzleId: oldest.id, source: 'exhausted' };
  return { puzzleId: null, source: null };
}

function isAwaitingCandidates(args: {
  readonly banded: PuzzleCandidateQueryResult;
  readonly fallback: PuzzleCandidateQueryResult;
  readonly exhausted: PuzzleCandidateQueryResult;
  readonly poolReady: boolean;
}): boolean {
  const { banded, fallback, exhausted, poolReady } = args;
  if (banded.isLoading) return true;
  if (banded.rows.length > 0) return false;
  if (fallback.isLoading) return true;
  if (fallback.rows.length === 0 && exhausted.isLoading) return true;
  return !poolReady;
}

export function computeNextPuzzleLoading(args: {
  myId: string;
  banded: PuzzleCandidateQueryResult;
  fallback: PuzzleCandidateQueryResult;
  exhausted: PuzzleCandidateQueryResult;
  puzzleId: string | null;
  localPuzzleTotal: number;
  poolReady: boolean;
  online: boolean;
}): boolean {
  const { myId, puzzleId, localPuzzleTotal } = args;
  const poolReady = args.poolReady || !args.online;
  if (myId.length === 0) return true;
  if (isAwaitingCandidates({ ...args, poolReady })) return true;
  if (puzzleId !== null) return false;
  return localPuzzleTotal === 0 && !poolReady;
}
