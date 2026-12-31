import sql, { join } from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';
import { PROFILES_BY_IDS_QUERY_NAME } from './profiles-by-ids-name';

const NAMES_OF_STRANGERS_LAST_MS = 15 * 60 * 1_000;

export const profilesByIds = defineQuery({
  hydrates: ['profile'],
  name: PROFILES_BY_IDS_QUERY_NAME,
  changesWith: 'followed',
  trustedForMs: NAMES_OF_STRANGERS_LAST_MS,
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
        CASE WHEN p.deleted_at IS NULL THEN p.username ELSE '' END AS username,
        CASE WHEN p.deleted_at IS NULL THEN p.username_norm END AS username_norm,
        CASE WHEN p.deleted_at IS NULL THEN p.avatar_config END AS avatar_config,
        CASE WHEN p.deleted_at IS NULL THEN p.account_kind END AS account_kind,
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
        AND CASE WHEN my_block.blocker_id IS NULL THEN their_block.blocker_id END IS NULL
      ORDER BY p.id
`);
    return { profile: rows };
  },
});
