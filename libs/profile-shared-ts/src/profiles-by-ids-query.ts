import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import * as z from 'zod';
import { PROFILES_BY_IDS_QUERY_NAME } from './profiles-by-ids-name';

export const profilesByIds = defineQuery({
  name: PROFILES_BY_IDS_QUERY_NAME,
  params: z.object({
    ids: z.array(z.string().min(1)).min(1).max(200),
  }),
  sampleParams: { ids: ['id_x'] },
  limit: 200,
  async run(ctx, { ids }) {
    const profileIds: readonly string[] = ids;
    const rows = await ctx.db.query(sql`
      SELECT p.id, p.created_at, p.updated_at,
        CASE WHEN p.deleted_at IS NULL AND (b.blocker_id IS NULL OR b.deleted_at IS NOT NULL) THEN p.username ELSE '' END AS username,
        CASE WHEN p.deleted_at IS NULL AND (b.blocker_id IS NULL OR b.deleted_at IS NOT NULL) THEN p.username_norm ELSE NULL END AS username_norm,
        CASE WHEN p.deleted_at IS NULL AND (b.blocker_id IS NULL OR b.deleted_at IS NOT NULL) THEN p.avatar_config ELSE NULL END AS avatar_config,
        CASE WHEN p.deleted_at IS NULL AND (b.blocker_id IS NULL OR b.deleted_at IS NOT NULL) THEN p.account_kind ELSE NULL END AS account_kind,
        p.username_changed_at, p.deleted_at
      FROM profile AS p
      LEFT JOIN friends_blocks AS b ON b.blocker_id = p.id AND b.blocked_id = ${ctx.env.actorId}
      WHERE p.id IN (${join(profileIds)})
      ORDER BY p.id
`);
    return { profile: rows };
  },
});
