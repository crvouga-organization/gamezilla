import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { readFriendRequestRows } from './friends-batch-read';

export const friendRequests = defineQuery({
  name: 'friendRequests',
  limit: 500,
  async run(ctx) {
    const actor = ctx.env.actorId;
    const rows = await readFriendRequestRows(ctx, () =>
      ctx.db.query(sql`
        WITH mine AS (
          SELECT
            id, from_user_id, to_user_id, status,
            created_at, updated_at, responded_at, deleted_at
          FROM friends_requests
          WHERE from_user_id = ${actor}
          UNION
          SELECT
            id, from_user_id, to_user_id, status,
            created_at, updated_at, responded_at, deleted_at
          FROM friends_requests
          WHERE to_user_id = ${actor}
        )
        SELECT
          id, from_user_id, to_user_id, status,
          created_at, updated_at, responded_at, deleted_at
        FROM mine
        ORDER BY
          CASE WHEN status = 'pending' AND deleted_at IS NULL THEN 0 ELSE 1 END,
          created_at DESC,
          id
      `)
    );
    return { friends_requests: rows };
  },
});
