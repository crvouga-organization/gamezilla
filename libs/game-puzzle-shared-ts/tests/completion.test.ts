import { describe, expect, test } from 'bun:test';
import { derivePuzzleCompletion } from '@libs/game-puzzle-shared-ts/completion';
import type { PuzzleInteractionRow } from '@libs/game-puzzle-shared-ts/interaction-entities';
import type { PuzzleRatingEvent } from '@libs/game-puzzle-shared-ts/rating-event';

function row(
  partial: Partial<PuzzleInteractionRow> &
    Pick<PuzzleInteractionRow, 'kind' | 'puzzleId'>
): PuzzleInteractionRow {
  return {
    solveIdx: 0,
    uci: null,
    correct: null,
    puzzleRating: 1500,
    at: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function event(
  partial: Partial<PuzzleRatingEvent> & Pick<PuzzleRatingEvent, 'puzzleId'>
): PuzzleRatingEvent {
  return {
    puzzleRating: 1500,
    outcome: 'solved',
    scorePermille: 1000,
    ratingBefore: 1500,
    ratingAfter: 1580,
    ratingDeviationBefore: 350,
    ratingDeviationAfter: 290,
    at: '2026-01-01T00:00:01.000Z',
    ...partial,
  };
}

describe('derivePuzzleCompletion (§8 ledger)', () => {
  test('null while the current play has no terminal row', () => {
    const interactions = [
      row({ kind: 'started', puzzleId: 'p1' }),
      row({ kind: 'moved', puzzleId: 'p1', uci: 'e2e4', correct: true }),
    ];
    expect(
      derivePuzzleCompletion({
        interactions,
        puzzleId: 'p1',
        allInteractions: interactions,
        ratingEvents: [],
        profileRating: 1500,
      })
    ).toBeNull();
  });

  test('a solved play reports the ledger delta and the streak', () => {
    const interactions = [
      row({ kind: 'started', puzzleId: 'p1', at: '2026-01-01T00:00:00.000Z' }),
      row({
        kind: 'solved',
        puzzleId: 'p1',
        puzzleRating: 1420,
        at: '2026-01-01T00:00:01.000Z',
      }),
    ];
    expect(
      derivePuzzleCompletion({
        interactions,
        puzzleId: 'p1',
        allInteractions: interactions,
        ratingEvents: [
          event({ puzzleId: 'p1', ratingBefore: 1500, ratingAfter: 1552 }),
        ],
        profileRating: 1552,
      })
    ).toEqual({
      outcome: 'solved',
      stars: 3,
      ratingBefore: 1500,
      ratingAfter: 1552,
      delta: 52,
      streak: 1,
      puzzleRating: 1420,
      rated: true,
    });
  });
});

describe('derivePuzzleCompletion losses', () => {
  test('an abandoned play reports the ledger loss', () => {
    const interactions = [
      row({ kind: 'started', puzzleId: 'p1', at: '2026-01-01T00:00:00.000Z' }),
      row({
        kind: 'abandoned',
        puzzleId: 'p1',
        at: '2026-01-01T00:00:01.000Z',
      }),
    ];
    const completion = derivePuzzleCompletion({
      interactions,
      puzzleId: 'p1',
      allInteractions: interactions,
      ratingEvents: [
        event({
          puzzleId: 'p1',
          outcome: 'abandoned',
          scorePermille: 0,
          ratingBefore: 1500,
          ratingAfter: 1441,
        }),
      ],
      profileRating: 1441,
    });
    expect(completion?.outcome).toBe('abandoned');
    expect(completion?.delta).toBeLessThan(0);
    expect(completion?.rated).toBe(true);
  });
});

describe('derivePuzzleCompletion repeats', () => {
  test('a repeat play of the same puzzle is unrated and shows no delta', () => {
    const interactions = [
      row({ kind: 'started', puzzleId: 'p1', at: '2026-01-01T00:00:00.000Z' }),
      row({ kind: 'failed', puzzleId: 'p1', at: '2026-01-01T00:00:01.000Z' }),
      row({ kind: 'started', puzzleId: 'p1', at: '2026-01-02T00:00:00.000Z' }),
      row({ kind: 'solved', puzzleId: 'p1', at: '2026-01-02T00:00:01.000Z' }),
    ];
    const completion = derivePuzzleCompletion({
      interactions,
      puzzleId: 'p1',
      allInteractions: interactions,
      ratingEvents: [
        event({
          puzzleId: 'p1',
          outcome: 'failed',
          scorePermille: 0,
          ratingBefore: 1500,
          ratingAfter: 1441,
          at: '2026-01-01T00:00:01.000Z',
        }),
      ],
      profileRating: 1441,
    });
    expect(completion?.outcome).toBe('solved');
    expect(completion?.rated).toBe(false);
    expect(completion?.stars).toBe(2);
    expect(completion?.delta).toBe(0);
    expect(completion?.ratingAfter).toBe(1441);
  });

  test('ignores terminal rows from an earlier play of the same puzzle', () => {
    const interactions = [
      row({ kind: 'started', puzzleId: 'p1', at: '2026-01-01T00:00:00.000Z' }),
      row({ kind: 'solved', puzzleId: 'p1', at: '2026-01-01T00:00:01.000Z' }),
      row({ kind: 'started', puzzleId: 'p1', at: '2026-01-01T00:00:02.000Z' }),
    ];
    expect(
      derivePuzzleCompletion({
        interactions,
        puzzleId: 'p1',
        allInteractions: interactions,
        ratingEvents: [event({ puzzleId: 'p1' })],
        profileRating: 1580,
      })
    ).toBeNull();
  });
});

test('a hint on a retry leaves one star without affecting the rating', () => {
  const puzzleId = 'p1';
  const interactions = [
    row({ kind: 'started', puzzleId }),
    row({ kind: 'used-hint', puzzleId }),
    row({ kind: 'failed', puzzleId }),
    row({ kind: 'started', puzzleId }),
    row({ kind: 'used-hint', puzzleId }),
    row({ kind: 'solved', puzzleId, at: '2026-01-01T00:00:03.000Z' }),
  ];
  expect(
    derivePuzzleCompletion({
      puzzleId,
      interactions,
      allInteractions: interactions,
      ratingEvents: [],
      profileRating: 1400,
    })
  ).toMatchObject({ rated: false, delta: 0, stars: 1 });
});

test('finishing a replay in the same millisecond does not award the first score again', () => {
  const puzzleId = 'p1';
  const interactions = [
    row({ kind: 'started', puzzleId }),
    row({ kind: 'solved', puzzleId }),
    row({ kind: 'started', puzzleId }),
    row({ kind: 'failed', puzzleId }),
  ];
  const result = derivePuzzleCompletion({
    interactions,
    puzzleId,
    allInteractions: interactions,
    ratingEvents: [event({ puzzleId, at: '2026-01-01T00:00:00.000Z' })],
    profileRating: 1580,
  });
  expect(result).toMatchObject({ outcome: 'failed', rated: false, delta: 0 });
});

test('equal timestamps do not award the first rating gain or full stars on replay', () => {
  const puzzleId = 'p1';
  const start = row({ kind: 'started', puzzleId });
  const solved = row({ kind: 'solved', puzzleId });
  const ratingEvents = [event({ puzzleId, at: solved.at })];
  const score = (interactions: PuzzleInteractionRow[]) =>
    derivePuzzleCompletion({
      puzzleId,
      interactions,
      allInteractions: interactions,
      ratingEvents,
      profileRating: 1580,
    });
  expect(score([start, solved])).toMatchObject({
    rated: true,
    delta: 80,
    stars: 3,
  });
  expect(score([start, solved, start, solved])).toMatchObject({
    rated: false,
    delta: 0,
    stars: 2,
  });
  expect(
    score([
      start,
      solved,
      { ...start },
      row({ kind: 'used-hint', puzzleId }),
      { ...solved },
    ])
  ).toMatchObject({ rated: false, delta: 0, stars: 1 });
});
