import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';

import { friendIdsForMemberIncludingTombstonesSql } from './actor-visible-spaces-sql';

export const mySpaces = defineQuery({
  name: 'mySpaces',
  limit: 200,
  async run(ctx) {
    const actor = ctx.env.actorId;
    const rows = await ctx.db.query(sql`
      WITH friends AS (
        ${friendIdsForMemberIncludingTombstonesSql(actor)}
      ),
      visible AS (
        SELECT id FROM spaces WHERE host_member_id = ${actor}
        UNION
        SELECT id FROM spaces WHERE host_account_id = ${actor}
        UNION
        SELECT space_id AS id FROM spaces_users WHERE user_id = ${actor}
        UNION
        SELECT s.id FROM spaces AS s INNER JOIN friends AS fa ON s.host_account_id = fa.friend_id
        UNION
        SELECT s.id FROM spaces AS s INNER JOIN friends AS fm ON s.host_member_id = fm.friend_id
        UNION
        SELECT su.space_id AS id FROM spaces_users AS su INNER JOIN friends AS fu ON su.user_id = fu.friend_id
      )
      SELECT
        s.id, s.title, s.host_id, s.created_at, s.stopped_at, s.ended_at, s.visibility, s.discoverable,
        s.host_account_id, s.host_member_id, s.deleted_at
      FROM visible
      JOIN spaces AS s ON s.id = visible.id
      ORDER BY CASE WHEN (s.stopped_at IS NULL AND s.ended_at IS NULL) THEN 0 ELSE 1 END, s.id`);
    return { spaces: rows };
  },
});
