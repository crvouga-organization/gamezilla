import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';

export const PUZZLE_FEED_INTERACTION_LIMIT = 5000;

export const newestPuzzleInteractions = sql`
  NULLIF(activity_order, 0) DESC NULLS LAST, "at" DESC NULLS LAST
`;

export const puzzleFeedInteractionsQuery = defineQuery({
  hydrates: ['chess_puzzle_interactions'],
  name: 'chessPuzzleInteractions',
  changesWith: 'owner',
  limit: PUZZLE_FEED_INTERACTION_LIMIT,
  async run(ctx) {
    const rows = await ctx.db.query(sql`
      SELECT
        id, 
        owner_id, 
        puzzle_id, 
        puzzle_rating, 
        kind, 
        solve_idx,
        uci, 
        correct, 
        "at",
        activity_order,
        deleted_at
      FROM chess_puzzle_interactions
      WHERE owner_id = ${ctx.env.actorId}
      ORDER BY ${newestPuzzleInteractions}, id ASC
`);
    return { chess_puzzle_interactions: rows };
  },
});
