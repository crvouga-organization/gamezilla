import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';

export const PUZZLE_FEED_RATING_EVENT_LIMIT = 5000;

export const puzzleFeedRatingEventsQuery = defineQuery({
  hydrates: ['chess_puzzle_rating_events'],
  name: 'chessPuzzleRatingEvents',
  changesWith: 'owner',
  limit: PUZZLE_FEED_RATING_EVENT_LIMIT,
  async run(ctx) {
    const rows = await ctx.db.query(sql`
      SELECT
        id,
        owner_id,
        puzzle_id,
        puzzle_rating,
        outcome,
        score_permille,
        rating_before,
        rating_after,
        rating_deviation_before,
        rating_deviation_after,
        volatility_micros_after,
        "at",
        deleted_at
      FROM chess_puzzle_rating_events
      WHERE owner_id = ${ctx.env.actorId}
      ORDER BY "at" DESC NULLS LAST, id ASC
`);
    return { chess_puzzle_rating_events: rows };
  },
});
