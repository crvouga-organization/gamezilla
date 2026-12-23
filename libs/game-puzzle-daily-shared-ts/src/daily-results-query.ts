import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { DEFAULT_QUERY_LIMIT } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { DailyResultRow } from './daily-results';

export const DAILY_RESULTS_LIMIT = DEFAULT_QUERY_LIMIT;

export const puzzleDailyResultsOwned = defineQuery({
  name: 'puzzleDailyResultsOwned',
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
