import { expect, test } from 'bun:test';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { matchChoiceOf } from '@libs/game-matchmaking-shared-ts/match-choice';
import {
  type MultiplayerRating,
  rateMultiplayerRound,
} from '@libs/game-matchmaking-shared-ts/multiplayer-rating';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { rateFinishedGame } from '@libs/game-matchmaking-shared-ts/rate-finished-game';
import { MultiplayerRatingRepository } from '@libs/game-matchmaking-shared-ts/rating-repository';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { multiseatGame } from './multiseat-fixture';

type Score = 0 | 0.5 | 1 | null;
type RatingCase = Required<Pick<MultiplayerGame, 'outcome' | 'winners'>> & {
  readonly scores: readonly (readonly Score[])[];
};

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;

const PRIOR: readonly MultiplayerRating[] = [
  { rating: 1500, ratingDeviation: 80, volatilityMicros: 60_000, games: 40 },
  { rating: 1720, ratingDeviation: 120, volatilityMicros: 60_000, games: 15 },
  { rating: 1385, ratingDeviation: 60, volatilityMicros: 55_000, games: 90 },
  { rating: 1610, ratingDeviation: 200, volatilityMicros: 62_000, games: 3 },
];

const RATED: readonly RatingCase[] = [
  {
    outcome: 'draw',
    winners: 'white,red',
    scores: [
      [null, 1, 0.5, 1],
      [0, null, 0, 0.5],
      [0.5, 1, null, 1],
      [0, 0.5, 0, null],
    ],
  },
  {
    outcome: 'draw',
    winners: 'black,red,blue',
    scores: [
      [null, 0, 0, 0],
      [1, null, 0.5, 0.5],
      [1, 0.5, null, 0.5],
      [1, 0.5, 0.5, null],
    ],
  },
  {
    outcome: 'blue',
    winners: null,
    scores: [
      [null, 0.5, 0.5, 0],
      [0.5, null, 0.5, 0],
      [0.5, 0.5, null, 0],
      [1, 1, 1, null],
    ],
  },
  {
    outcome: 'draw',
    winners: null,
    scores: [
      [null, 0.5, 0.5, 0.5],
      [0.5, null, 0.5, 0.5],
      [0.5, 0.5, null, 0.5],
      [0.5, 0.5, 0.5, null],
    ],
  },
];

function rated(seat: number, scores: readonly Score[]): MultiplayerRating {
  return rateMultiplayerRound(
    present(PRIOR[seat], 'prior rating'),
    scores.flatMap((score, other) =>
      score === null
        ? []
        : [{ opponent: present(PRIOR[other], 'opponent rating'), score }]
    )
  );
}

test.each(RATED)(
  'ratings after $outcome $winners compare every pair: a winner beats the others, winners draw with each other, the others draw too',
  async ({ outcome, winners, scores }) => {
    const db = await openConformanceDb(MULTIPLAYER_TABLES);
    try {
      const game = multiseatGame({ outcome, winners, turn: '' });
      const pool = present(
        matchChoiceOf(game.time_control),
        'a rated clock'
      ).ratingPool;
      const ratings = new MultiplayerRatingRepository(db);
      for (const [seat, person] of PEOPLE.entries())
        await ratings.write(person, pool, present(PRIOR[seat], person), 0);

      const after = await rateFinishedGame(db, game, 1_000);

      const expected = scores.map((row, seat) => rated(seat, row));
      const stored = await ratings.readMany(PEOPLE, pool);
      expect(PEOPLE.map((person) => stored.get(person))).toEqual(expected);
      expect([
        after.white_rating_diff,
        after.black_rating_diff,
        after.red_rating_diff,
        after.blue_rating_diff,
      ]).toEqual(
        expected.map(
          ({ rating }, seat) => rating - (PRIOR[seat]?.rating ?? Number.NaN)
        )
      );
    } finally {
      await db.disconnect();
    }
  }
);
