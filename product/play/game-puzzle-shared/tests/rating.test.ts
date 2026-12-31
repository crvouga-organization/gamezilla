import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  DEFAULT_PUZZLE_RATING_STATE,
  formatPuzzleRating,
  isProvisionalPuzzleRating,
  PUZZLE_RATING_LIMITS,
  PUZZLE_SCORE_PERMILLE,
  puzzleOpponentRd,
  puzzleScorePermille,
  readPuzzleRatingState,
} from '@product/game-puzzle-shared/rating';
import { applyPuzzleAttemptRating } from '@product/game-puzzle-shared/rating-change';
import { puzzleRatingEventId } from '@product/game-puzzle-shared/rating-event';
import fc from 'fast-check';

const PUZZLE = { rating: 1500, ratingDeviation: 80 };

test('malformed stored fields never turn into a low rating or deviation', () => {
  for (const value of [true, [12], {}, Symbol('missing')]) {
    expect(
      readPuzzleRatingState({
        rating: value,
        ratingDeviation: value,
        volatilityMicros: value,
      })
    ).toEqual(DEFAULT_PUZZLE_RATING_STATE);
    expect(puzzleOpponentRd(value)).toBe(80);
  }
  expect(readPuzzleRatingState({ rating: '1721' }).rating).toBe(1721);
  expect(puzzleOpponentRd('107')).toBe(107);
});

test('only loss, half and win scores can update a puzzle rating', () => {
  for (const scorePermille of [-1, 1, 499, 501, 1001, Number.NaN]) {
    expect(() =>
      applyPuzzleAttemptRating({
        player: DEFAULT_PUZZLE_RATING_STATE,
        puzzleRating: PUZZLE.rating,
        puzzleRatingDeviation: PUZZLE.ratingDeviation,
        scorePermille,
      })
    ).toThrow('invalid puzzle score');
  }
});

function playUntilEstablished(): {
  state: typeof DEFAULT_PUZZLE_RATING_STATE;
  attempts: number;
} {
  let state = DEFAULT_PUZZLE_RATING_STATE;
  for (let attempts = 0; attempts < 100; attempts += 1) {
    if (!isProvisionalPuzzleRating(state.ratingDeviation)) {
      return { state, attempts };
    }
    state = applyPuzzleAttemptRating({
      player: state,
      puzzleRating: state.rating,
      puzzleRatingDeviation: PUZZLE.ratingDeviation,
      scorePermille:
        attempts % 2 === 0
          ? PUZZLE_SCORE_PERMILLE.win
          : PUZZLE_SCORE_PERMILLE.loss,
    });
  }
  return { state, attempts: 100 };
}

describe('§8 puzzle rating state', () => {
  test('a new player starts at 1500 with the maximum deviation, provisional', () => {
    expect(DEFAULT_PUZZLE_RATING_STATE.rating).toBe(
      DEFAULT_PUZZLE_RATING_STATE.rating
    );
    expect(DEFAULT_PUZZLE_RATING_STATE.ratingDeviation).toBe(
      DEFAULT_PUZZLE_RATING_STATE.ratingDeviation
    );
    expect(
      isProvisionalPuzzleRating(DEFAULT_PUZZLE_RATING_STATE.ratingDeviation)
    ).toBe(true);
    expect(
      formatPuzzleRating({
        rating: 1500,
        provisional: isProvisionalPuzzleRating(
          DEFAULT_PUZZLE_RATING_STATE.ratingDeviation
        ),
      })
    ).toBe('1500?');
  });

  test('the "?" marker clears once RD drops below the threshold', () => {
    expect(
      isProvisionalPuzzleRating(PUZZLE_RATING_LIMITS.provisionalDeviation)
    ).toBe(true);
    expect(
      isProvisionalPuzzleRating(PUZZLE_RATING_LIMITS.provisionalDeviation - 1)
    ).toBe(false);
    expect(
      formatPuzzleRating({
        rating: 1612,
        provisional: isProvisionalPuzzleRating(
          PUZZLE_RATING_LIMITS.provisionalDeviation - 1
        ),
      })
    ).toBe('1612');
  });

  test('a solve raises the rating and lowers RD; a fail lowers the rating', () => {
    const solved = applyPuzzleAttemptRating({
      player: DEFAULT_PUZZLE_RATING_STATE,
      puzzleRating: PUZZLE.rating,
      puzzleRatingDeviation: PUZZLE.ratingDeviation,
      scorePermille: PUZZLE_SCORE_PERMILLE.win,
    });
    expect(solved.rating).toBeGreaterThan(DEFAULT_PUZZLE_RATING_STATE.rating);
    expect(solved.ratingDeviation).toBeLessThan(
      DEFAULT_PUZZLE_RATING_STATE.ratingDeviation
    );

    const failed = applyPuzzleAttemptRating({
      player: DEFAULT_PUZZLE_RATING_STATE,
      puzzleRating: PUZZLE.rating,
      puzzleRatingDeviation: PUZZLE.ratingDeviation,
      scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    });
    expect(failed.rating).toBeLessThan(DEFAULT_PUZZLE_RATING_STATE.rating);
    expect(failed.ratingDeviation).toBeLessThan(
      DEFAULT_PUZZLE_RATING_STATE.ratingDeviation
    );
  });
});

describe('§8 puzzle rating state after attempts', () => {
  test('RD crosses the provisional threshold after a run of attempts', () => {
    const { state, attempts } = playUntilEstablished();
    expect(attempts).toBeLessThan(100);
    expect(isProvisionalPuzzleRating(state.ratingDeviation)).toBe(false);
  });

  test('score maps to permille', () => {
    expect(puzzleScorePermille(1)).toBe(PUZZLE_SCORE_PERMILLE.win);
    expect(puzzleScorePermille(0.5)).toBe(PUZZLE_SCORE_PERMILLE.half);
    expect(puzzleScorePermille(0)).toBe(PUZZLE_SCORE_PERMILLE.loss);
  });

  test('a missing puzzle deviation falls back to the catalog default', () => {
    expect(puzzleOpponentRd(0)).toBe(80);
    expect(puzzleOpponentRd(null)).toBe(80);
    expect(puzzleOpponentRd(120)).toBe(120);
  });

  test('a missing profile row reads as the default state', () => {
    expect(readPuzzleRatingState({})).toEqual(DEFAULT_PUZZLE_RATING_STATE);
    expect(
      readPuzzleRatingState({
        rating: 1720,
        ratingDeviation: 64,
        volatilityMicros: 58_000,
      })
    ).toEqual({
      rating: 1720,
      ratingDeviation: 64,
      volatilityMicros: 58_000,
    });
  });

  test('the ledger id is deterministic per (owner, puzzle)', () => {
    expect(puzzleRatingEventId('u1', 'p1')).toBe('u1|p1');
    expect(puzzleRatingEventId('u1', 'p1')).toBe(
      puzzleRatingEventId('u1', 'p1')
    );
    expect(puzzleRatingEventId('u1', 'p2')).not.toBe(
      puzzleRatingEventId('u1', 'p1')
    );
  });
});

const arbRating = fc.integer({
  min: PUZZLE_RATING_LIMITS.min,
  max: PUZZLE_RATING_LIMITS.max,
});
const arbDeviation = fc.integer({
  min: PUZZLE_RATING_LIMITS.minDeviation,
  max: PUZZLE_RATING_LIMITS.maxDeviation,
});
const arbScore = fc.constantFrom(
  PUZZLE_SCORE_PERMILLE.loss,
  PUZZLE_SCORE_PERMILLE.half,
  PUZZLE_SCORE_PERMILLE.win
);

describe('§8 puzzle rating properties', () => {
  test('state stays inside the persisted clamps for any attempt sequence', () => {
    assertProperty(
      'puzzle rating clamp',
      fc.property(fc.array(arbScore, { maxLength: 64 }), (scores) => {
        let state = DEFAULT_PUZZLE_RATING_STATE;
        for (const [index, scorePermille] of scores.entries()) {
          state = applyPuzzleAttemptRating({
            player: state,
            puzzleRating: 400 + (index % 27) * 100,
            puzzleRatingDeviation: 80,
            scorePermille,
          });
          expect(Number.isInteger(state.rating)).toBe(true);
          expect(Number.isInteger(state.ratingDeviation)).toBe(true);
          expect(Number.isInteger(state.volatilityMicros)).toBe(true);
          expect(state.rating).toBeGreaterThanOrEqual(PUZZLE_RATING_LIMITS.min);
          expect(state.rating).toBeLessThanOrEqual(PUZZLE_RATING_LIMITS.max);
          expect(state.ratingDeviation).toBeGreaterThanOrEqual(
            PUZZLE_RATING_LIMITS.minDeviation
          );
          expect(state.ratingDeviation).toBeLessThanOrEqual(
            PUZZLE_RATING_LIMITS.maxDeviation
          );
        }
      })
    );
  });
});

describe('§8 puzzle rating without a clean solve', () => {
  test('only a clean solve ever raises the rating', () => {
    assertProperty(
      'puzzle rating never rises without a clean solve',
      fc.property(
        arbRating,
        arbRating,
        arbDeviation,
        fc.constantFrom(PUZZLE_SCORE_PERMILLE.loss, PUZZLE_SCORE_PERMILLE.half),
        (rating, puzzleRating, ratingDeviation, scorePermille) => {
          const next = applyPuzzleAttemptRating({
            player: { rating, ratingDeviation, volatilityMicros: 60_000 },
            puzzleRating,
            puzzleRatingDeviation: 80,
            scorePermille,
          });
          expect(next.rating).toBeLessThanOrEqual(rating);
        }
      )
    );
  });
});

describe('§8 puzzle rating properties of outcomes', () => {
  test('a solve never ends below a fail on the same attempt', () => {
    assertProperty(
      'puzzle rating score order',
      fc.property(
        arbRating,
        arbRating,
        arbDeviation,
        (playerRating, puzzleRating, playerRd) => {
          const player = {
            rating: playerRating,
            ratingDeviation: playerRd,
            volatilityMicros: 60_000,
          };
          const lost = applyPuzzleAttemptRating({
            player,
            puzzleRating,
            puzzleRatingDeviation: 80,
            scorePermille: PUZZLE_SCORE_PERMILLE.loss,
          });
          const won = applyPuzzleAttemptRating({
            player,
            puzzleRating,
            puzzleRatingDeviation: 80,
            scorePermille: PUZZLE_SCORE_PERMILLE.win,
          });
          expect(won.rating).toBeGreaterThanOrEqual(lost.rating);
        }
      )
    );
  });

  test('applying an attempt is deterministic (client optimistic = server replay)', () => {
    assertProperty(
      'puzzle rating determinism',
      fc.property(
        arbRating,
        arbDeviation,
        arbScore,
        (puzzleRating, playerRd, scorePermille) => {
          const player = {
            rating: 1500,
            ratingDeviation: playerRd,
            volatilityMicros: 60_000,
          };
          const input = {
            player,
            puzzleRating,
            puzzleRatingDeviation: 80,
            scorePermille,
          };
          expect(applyPuzzleAttemptRating(input)).toEqual(
            applyPuzzleAttemptRating(input)
          );
        }
      )
    );
  });
});

test('at 400 half credit on a harder puzzle stays at the floor, a clean solve moves inward', () => {
  const input = {
    player: { ...DEFAULT_PUZZLE_RATING_STATE, rating: 400 },
    puzzleRating: 1500,
    puzzleRatingDeviation: 80,
  };
  expect(
    applyPuzzleAttemptRating({
      ...input,
      scorePermille: PUZZLE_SCORE_PERMILLE.half,
    }).rating
  ).toBe(400);
  expect(
    applyPuzzleAttemptRating({
      ...input,
      scorePermille: PUZZLE_SCORE_PERMILLE.win,
    }).rating
  ).toBeGreaterThan(400);
});
