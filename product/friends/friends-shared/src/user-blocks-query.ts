import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { readUserBlockRows } from './friends-batch-read';

export const userBlocks = defineQuery({
  name: 'userBlocks',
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
