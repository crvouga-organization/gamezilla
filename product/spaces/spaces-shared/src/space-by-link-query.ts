import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import * as z from 'zod';
import {
  actorVisibleSpacesPredicateSql,
  isOwnSpaceHere,
} from './actor-visible-spaces-sql';

export const spaceByLink = defineQuery({
  name: 'spaceByLink',
  changesWith: 'followed',
  entryChannel: ({ spaceId }, { actorId }) => [
    ownerTopic(actorId),
    `room:${spaceId}`,
  ],
  heldByNewOwner: isOwnSpaceHere,
  params: z.object({ spaceId: z.string().min(1) }),
  sampleParams: { spaceId: 'space_x' },
  limit: 1,
  async run(ctx, { spaceId }) {
    const visible = actorVisibleSpacesPredicateSql(ctx.env.actorId);
    const rows = await ctx.db.query(sql`
      SELECT
        id, title, host_id, created_at, stopped_at, ended_at, visibility, discoverable,
        host_account_id, host_member_id, deleted_at
      FROM spaces
      WHERE id = ${spaceId} AND visibility = 'public'
      UNION
      SELECT
        id, title, host_id, created_at, stopped_at, ended_at, visibility, discoverable,
        host_account_id, host_member_id, deleted_at
      FROM spaces
      WHERE id = ${spaceId} AND ${visible}
      ORDER BY id`);
    return { spaces: rows };
  },
});
