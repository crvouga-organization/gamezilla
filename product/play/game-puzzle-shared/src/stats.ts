import { compareCodeUnit } from './code-unit-compare';
import { deriveCurrentStreak } from './derive';
import type {
  PuzzleInteractionRow,
  PuzzleOutcomeKind,
} from './interaction-entities';
import { isOutcomeKind, PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { resolveProfilePuzzleRating } from './pool-ratings';
import {
  DEFAULT_PUZZLE_RATING_STATE,
  isProvisionalPuzzleRating,
} from './rating';
import type { PuzzleRatingEvent } from './rating-event';
import { ratingEventDelta } from './rating-event';

export type PuzzleStats = {
  readonly currentRating: number;
  readonly ratingDeviation: number;
  readonly provisional: boolean;
  readonly totalPlayed: number;
  readonly totalSolved: number;
  readonly accuracy: number;
  readonly currentStreak: number;
  readonly bestStreak: number;
  readonly ratingSeries: readonly number[];
};

export type PuzzleGameLogEntry = {
  readonly activityOrder?: number | undefined;
  readonly puzzleId: string;
  readonly puzzleRating: number;
  readonly outcome: PuzzleOutcomeKind;
  readonly ratingBefore: number;
  readonly ratingAfter: number;
  readonly delta: number;
  readonly rated: boolean;
  readonly at: string;
};

function sortRatingEventsAscending(
  events: readonly PuzzleRatingEvent[]
): readonly PuzzleRatingEvent[] {
  return [...events].sort((a, b) => compareCodeUnit(a.at, b.at));
}

function deriveBestStreak(events: readonly PuzzleRatingEvent[]): number {
  let best = 0;
  let current = 0;
  for (const event of events) {
    if (event.outcome === 'solved') {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  }
  return best;
}

export type PuzzleStatsInput = {
  readonly profileRating: number;
  readonly profileRatingDeviation: number;
  readonly ratingEvents: readonly PuzzleRatingEvent[];
  readonly interactions: readonly PuzzleInteractionRow[];
};

export function derivePuzzleStats(args: PuzzleStatsInput): PuzzleStats {
  const events = sortRatingEventsAscending(args.ratingEvents);
  const totalPlayed = events.length;
  const totalSolved = events.filter((e) => e.outcome === 'solved').length;
  const accuracy =
    totalPlayed > 0 ? Math.round((totalSolved / totalPlayed) * 100) : 0;
  const first = events[0];
  const seedRating = first?.ratingBefore ?? DEFAULT_PUZZLE_RATING_STATE.rating;
  const rating = resolveProfilePuzzleRating(args.profileRating);
  const ratingDeviation =
    args.profileRatingDeviation > 0
      ? args.profileRatingDeviation
      : DEFAULT_PUZZLE_RATING_STATE.ratingDeviation;

  return {
    currentRating: rating,
    ratingDeviation,
    provisional: isProvisionalPuzzleRating(ratingDeviation),
    totalPlayed,
    totalSolved,
    accuracy,
    currentStreak: deriveCurrentStreak(args.interactions),
    bestStreak: deriveBestStreak(events),
    ratingSeries: [seedRating, ...events.map((e) => e.ratingAfter)],
  };
}

function unratedRepeats(
  ratedAt: ReadonlyMap<string, string>,
  interactions: readonly PuzzleInteractionRow[]
): PuzzleGameLogEntry[] {
  const repeats: PuzzleGameLogEntry[] = [];
  const playStart = new Map<string, string>();
  const finished = new Set<string>();
  for (const row of [...interactions].sort(
    (a, b) =>
      (a.activityOrder ?? 0) - (b.activityOrder ?? 0) ||
      compareCodeUnit(a.at, b.at)
  )) {
    const rated = ratedAt.get(row.puzzleId);
    if (rated === undefined) continue;
    if (row.kind === PUZZLE_INTERACTION_KIND.started) {
      playStart.set(row.puzzleId, row.at);
      continue;
    }
    if (!isOutcomeKind(row.kind)) continue;
    const start = playStart.get(row.puzzleId);
    playStart.delete(row.puzzleId);
    const repeat = finished.has(row.puzzleId);
    finished.add(row.puzzleId);
    const isFirstRated =
      !repeat &&
      (start !== undefined
        ? compareCodeUnit(start, rated) <= 0
        : compareCodeUnit(row.at, rated) <= 0);
    if (isFirstRated) continue;
    repeats.push({
      activityOrder: row.activityOrder,
      puzzleId: row.puzzleId,
      puzzleRating: row.puzzleRating,
      outcome: row.kind,
      ratingBefore: 0,
      ratingAfter: 0,
      delta: 0,
      rated: false,
      at: row.at,
    });
  }
  return repeats;
}

export function derivePuzzleGameLog(
  ratingEvents: readonly PuzzleRatingEvent[],
  interactions: readonly PuzzleInteractionRow[]
): PuzzleGameLogEntry[] {
  const rated = ratingEvents.map(
    (event): PuzzleGameLogEntry => ({
      puzzleId: event.puzzleId,
      puzzleRating: event.puzzleRating,
      outcome: event.outcome,
      ratingBefore: event.ratingBefore,
      ratingAfter: event.ratingAfter,
      delta: ratingEventDelta(event),
      rated: true,
      at: event.at,
    })
  );
  const ratedAt = new Map(ratingEvents.map((e) => [e.puzzleId, e.at]));
  const repeats = unratedRepeats(ratedAt, interactions);
  return [...repeats.reverse(), ...rated].sort((a, b) =>
    compareCodeUnit(b.at, a.at)
  );
}
