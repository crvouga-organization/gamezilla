import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { DEFAULT_QUERY_LIMIT } from '@platform/sync-engine-shared/queries-types';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import type { DailyResultRow } from './daily-results';

const DAILY_RESULTS_LIMIT = DEFAULT_QUERY_LIMIT;

export const puzzleDailyResultsOwned = defineQuery({
  hydrates: ['puzzle_content_daily_results'],
  name: 'puzzleDailyResultsOwned',
  changesWith: 'owner',
  limit: DAILY_RESULTS_LIMIT,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  async run(ctx) {
    return {
      puzzle_content_daily_results: await ctx.db.query(sql<DailyResultRow>`
        SELECT * FROM puzzle_content_daily_results
        WHERE owner_id = ${ctx.env.actorId}
        ORDER BY day DESC, game_id ASC
      `),
    };
  },
});
