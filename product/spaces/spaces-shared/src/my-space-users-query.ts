import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';

export const mySpaceUsers = defineQuery({
  name: 'mySpaceUsers',
  async run(ctx) {
    const actor = ctx.env.actorId;
    const rows = await ctx.db.query(sql`
      WITH mine AS (
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_member_id = ${actor}
        UNION
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_account_id = ${actor}
        UNION
        SELECT member.space_id FROM spaces_users AS member WHERE member.user_id = ${actor}
      )
      SELECT
        su.id,
        su.space_id,
        su.user_id,
        su.created_at,
        su.created_by_account_id,
        su.joined,
        su.participation_revision,
        su.deleted_at
      FROM mine
      JOIN spaces_users AS su ON su.space_id = mine.space_id
      ORDER BY su.id
`);
    return { spaces_users: rows };
  },
});
