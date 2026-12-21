import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import * as z from 'zod';

import { friendIdsForMemberIncludingTombstonesSql } from './actor-visible-spaces-sql';

export const spaceByLink = defineQuery({
  name: 'spaceByLink',
  params: z.object({ spaceId: z.string().min(1) }),
  sampleParams: { spaceId: 'space_x' },
  limit: 1,
  async run(ctx, { spaceId }) {
    const actor = ctx.env.actorId;
    const rows = await ctx.db.query(sql`
      WITH friends AS (
        ${friendIdsForMemberIncludingTombstonesSql(actor)}
      )
      SELECT
        s.id, s.title, s.host_id, s.created_at, s.stopped_at, s.ended_at, s.visibility,
        s.host_account_id, s.host_member_id, s.deleted_at
      FROM spaces AS s
      WHERE s.id = ${spaceId}
        AND (
          s.visibility = 'public'
          OR s.host_member_id = ${actor}
          OR s.host_account_id = ${actor}
          OR EXISTS (
            SELECT 1 FROM spaces_users AS su
            WHERE su.space_id = s.id AND su.user_id = ${actor}
          )
          OR EXISTS (
            SELECT 1 FROM friends AS f
            WHERE f.friend_id = s.host_account_id OR f.friend_id = s.host_member_id
          )
          OR EXISTS (
            SELECT 1 FROM spaces_users AS su
            INNER JOIN friends AS f ON su.user_id = f.friend_id
            WHERE su.space_id = s.id
          )
        )
      ORDER BY s.id`);
    return { spaces: rows };
  },
});
