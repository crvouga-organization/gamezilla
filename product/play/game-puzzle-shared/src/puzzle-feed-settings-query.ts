import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readChessPuzzleFeedSettingsRows } from './profile-query';

export const puzzleFeedSettingsQuery = defineQuery({
  name: 'chessPuzzleFeedSettings',
  changesWith: 'owner',
  async run(ctx) {
    const rows = await readChessPuzzleFeedSettingsRows(ctx, () =>
      ctx.db.query(sql`
        SELECT id, owner_id, config, deleted_at
        FROM chess_puzzle_feed_settings
        WHERE owner_id = ${ctx.env.actorId}
        ORDER BY id
      `)
    );
    return { chess_puzzle_feed_settings: rows };
  },
});
