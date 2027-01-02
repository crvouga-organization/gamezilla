import sql, { empty } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

export const PUZZLE_FEED_INTERACTION_LIMIT = 5000;

export const newestPuzzleInteractions = sql`
  NULLIF(activity_order, 0) DESC NULLS LAST, "at" DESC NULLS LAST
`;

function maxActivityOrder(rows: readonly QueryRow[]): number {
  let max = 0;
  for (const row of rows) {
    const order = Number(row['activity_order']);
    if (Number.isSafeInteger(order) && order > max) max = order;
  }
  return max;
}

function sinceOrderOf(bookmark: Bookmark | undefined): number | null {
  if (bookmark === undefined || bookmark.changedBehind) return null;
  return /^\d+$/.test(bookmark.mark) ? Number(bookmark.mark) : 0;
}

export const puzzleFeedInteractionsQuery = defineQuery({
  hydrates: ['chess_puzzle_interactions'],
  name: 'chessPuzzleInteractions',
  changesWith: 'owner',
  limit: PUZZLE_FEED_INTERACTION_LIMIT,
  bookmark: {
    next: ({ chess_puzzle_interactions: rows = [] }, isWhole) => {
      if (!isWhole) return null;
      const max = maxActivityOrder(rows);
      return max > 0 ? String(max) : null;
    },
    open: async () => [],
  },
  async run({ db, env, bookmark }) {
    const since = sinceOrderOf(bookmark);
    const rows = await db.query(sql`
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
      WHERE owner_id = ${env.actorId}
        ${since === null ? empty : sql`AND activity_order >= ${since}`}
      ORDER BY ${newestPuzzleInteractions}, id ASC
`);
    return { chess_puzzle_interactions: rows };
  },
});
