import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { PUZZLE_SCORE_PERMILLE } from '@product/game-puzzle-shared/rating';
import {
  type PuzzleRatingEventSqlRow,
  ratingEventFromSql,
} from '@product/game-puzzle-shared/rating-event';
import {
  derivePuzzleGameLog,
  derivePuzzleStats,
} from '@product/game-puzzle-shared/stats';
import {
  env,
  OWNER,
  openDb,
  readProfile,
  seedCatalogue,
  seedPlayerMoves,
} from './rating-attempt-fixture';

const LEFT_AT_MS = 1_700_000_000_000;
const VISIT = [
  { puzzleId: 'p5', outcome: 'solved' },
  { puzzleId: 'p1', outcome: 'solved' },
  { puzzleId: 'p4', outcome: 'solved' },
  { puzzleId: 'p2', outcome: 'failed' },
  { puzzleId: 'p3', outcome: 'solved' },
] as const;

type Played = (typeof VISIT)[number];

const result = ({ puzzleId, outcome }: Played) => ({
  attemptKey: `play-${puzzleId}`,
  solveIdx: 3,
  puzzleId,
  puzzleRating: 1500,
  puzzleRatingDeviation: 80,
  outcome,
  scorePermille:
    outcome === 'solved'
      ? PUZZLE_SCORE_PERMILLE.win
      : PUZZLE_SCORE_PERMILLE.loss,
});

async function rateTheVisit(db: SqlClient): Promise<void> {
  for (const { puzzleId } of VISIT) {
    await seedCatalogue(db, puzzleId, 1500);
    await seedPlayerMoves(db, puzzleId);
  }
  await db.run(sql`
    DELETE FROM chess_puzzle_interactions WHERE puzzle_id = ${'p2'}
  `);
  const [first, second, third, fourth, last] = VISIT;
  await ratePuzzleAttemptMutation.run(
    { tx: db, env: env(LEFT_AT_MS) },
    {
      ...result(last),
      ownerId: OWNER,
      earlier: [first, second, third, fourth].map(result),
    }
  );
}

async function ratingEvents(db: SqlClient) {
  const rows = await db.query(sql<PuzzleRatingEventSqlRow>`
    SELECT * FROM chess_puzzle_rating_events ORDER BY "at" ASC, id
  `);
  return rows.map(ratingEventFromSql);
}

// regression: puzzle-ratings-of-one-visit-lose-their-order
test('the puzzles of one visit stay in the order they were played', async () => {
  const db = await openDb();
  try {
    await rateTheVisit(db);
    const events = await ratingEvents(db);
    const played = VISIT.map(({ puzzleId }) => puzzleId);
    expect(events.map((event) => event.puzzleId)).toEqual(played);
    expect(
      derivePuzzleGameLog(events, []).map((entry) => entry.puzzleId)
    ).toEqual(played.toReversed());
    for (const [index, event] of events.slice(1).entries())
      expect(event.ratingBefore).toBe(events[index]?.ratingAfter ?? 0);
    const [profile] = await readProfile(db);
    const { bestStreak, ratingSeries } = derivePuzzleStats({
      profileRating: profile?.rating ?? 0,
      profileRatingDeviation: profile?.rating_deviation ?? 0,
      ratingEvents: events,
      interactions: [],
    });
    expect(bestStreak).toBe(3);
    expect(ratingSeries.at(-1)).toBe(profile?.rating);
    expect(new Date(events.at(-1)?.at ?? 0).getTime()).toBe(LEFT_AT_MS);
  } finally {
    await db.disconnect();
  }
});
