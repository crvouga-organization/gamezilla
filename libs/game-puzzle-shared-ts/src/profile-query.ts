import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { readChessPuzzleProfileRows } from './puzzle-session-batch-read';

export const chessPuzzleProfile = defineQuery({
  name: 'chessPuzzleProfile',
  async run(ctx) {
    const rows = await readChessPuzzleProfileRows(ctx, () =>
      ctx.db.query(sql`
        SELECT
          id,
          owner_id,
          rating,
          rating_deviation,
          volatility_micros,
          last_interaction_at,
          deleted_at
        FROM chess_puzzle_profiles
        WHERE owner_id = ${ctx.env.actorId}
        ORDER BY id
      `)
    );
    return { chess_puzzle_profiles: rows };
  },
});
