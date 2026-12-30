import sql, { join } from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';
import { PROFILES_BY_IDS_QUERY_NAME } from './profiles-by-ids-name';

const IS_NAMED = sql`
  p.deleted_at IS NULL
  AND (their_block.blocker_id IS NULL OR my_block.blocker_id IS NOT NULL)`;

export const profilesByIds = defineQuery({
  hydrates: ['profile'],
  name: PROFILES_BY_IDS_QUERY_NAME,
  changesWith: 'followed',
  noticesLater: ['friends_blocks'],
  heldByNewOwner: ({ env }, { ids }) =>
    Promise.resolve(ids.every((id) => id === env.actorId)),
  params: z.object({
    ids: z.array(z.string().min(1)).min(1).max(200),
  }),
  sampleParams: { ids: ['id_x'] },
  limit: 200,
  async run(ctx, { ids }) {
    const profileIds: readonly string[] = ids;
    const rows = await ctx.db.query(sql`
      SELECT p.id, p.created_at, p.updated_at,
        CASE WHEN ${IS_NAMED} THEN p.username ELSE '' END AS username,
        CASE WHEN ${IS_NAMED} THEN p.username_norm ELSE NULL END AS username_norm,
        CASE WHEN ${IS_NAMED} THEN p.avatar_config ELSE NULL END AS avatar_config,
        CASE WHEN ${IS_NAMED} THEN p.account_kind ELSE NULL END AS account_kind,
        p.username_changed_at, p.deleted_at
      FROM profile AS p
      LEFT JOIN friends_blocks AS their_block
        ON their_block.blocker_id = p.id
          AND their_block.blocked_id = ${ctx.env.actorId}
          AND their_block.deleted_at IS NULL
      LEFT JOIN friends_blocks AS my_block
        ON my_block.blocker_id = ${ctx.env.actorId}
          AND my_block.blocked_id = p.id
          AND my_block.deleted_at IS NULL
      WHERE p.id IN (${join(profileIds)})
      ORDER BY p.id
`);
    return { profile: rows };
  },
});
