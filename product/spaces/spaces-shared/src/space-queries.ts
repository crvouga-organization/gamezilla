import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import * as z from 'zod';
import {
  actorVisibleSpacesPredicateSql,
  isOwnSpaceHere,
} from './actor-visible-spaces-sql';
import { hostBlockJoinSql } from './host-block-sql';
import { roomTopic } from './space-room-topic';

const spaceParams = z.object({ spaceId: z.string().min(1) });

export function spaceDetailsSql() {
  return sql`SELECT s.id, s.title, s.host_id, s.created_at, s.stopped_at, s.ended_at, s.visibility, s.discoverable,
      s.host_account_id, s.host_member_id, s.deleted_at
    FROM spaces AS s`;
}

export const spaceByLink = defineQuery({
  hydrates: ['spaces'],
  name: 'spaceByLink',
  changesWith: 'followed',
  entryChannel: ({ spaceId }, { actorId }) => [
    ownerTopic(actorId),
    roomTopic(spaceId),
  ],
  heldByNewOwner: isOwnSpaceHere,
  params: spaceParams,
  sampleParams: { spaceId: 'space_x' },
  limit: 1,
  async run(ctx, { spaceId }) {
    const visible = actorVisibleSpacesPredicateSql(ctx.env.actorId);
    const details = spaceDetailsSql();
    const rows = await ctx.db.query(sql`
      ${details} ${hostBlockJoinSql(ctx.env.actorId)} WHERE s.id = ${spaceId} AND host_block.blocker_id IS NULL AND s.visibility = 'public'
      UNION
      ${details} ${hostBlockJoinSql(ctx.env.actorId)} WHERE s.id = ${spaceId} AND host_block.blocker_id IS NULL AND ${visible}
      ORDER BY 1`);
    return { spaces: rows };
  },
});
