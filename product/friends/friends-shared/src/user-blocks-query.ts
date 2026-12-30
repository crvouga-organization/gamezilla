import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readUserBlockRows } from './friends-batch-read';

export const userBlocks = defineQuery({
  hydrates: ['friends_blocks'],
  name: 'userBlocks',
  changesWith: 'owner',
  limit: 500,
  async run(ctx) {
    const rows = await readUserBlockRows(ctx, () =>
      ctx.db.query(sql`
        WITH mine AS (
          SELECT id, blocker_id, blocked_id, created_at, deleted_at
          FROM friends_blocks
          WHERE blocker_id = ${ctx.env.actorId}
          UNION
          SELECT id, blocker_id, blocked_id, created_at, deleted_at
          FROM friends_blocks
          WHERE blocked_id = ${ctx.env.actorId}
        )
        SELECT id, blocker_id, blocked_id, created_at, deleted_at
        FROM mine
        ORDER BY
          CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END,
          created_at DESC,
          id
      `)
    );
    return { friends_blocks: rows };
  },
});
