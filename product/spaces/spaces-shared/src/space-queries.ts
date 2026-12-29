import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import { ACCESS_SOURCES } from '@product/permissions-shared/access-facts';
import { MEMBERSHIP_THEMES } from '@product/permissions-shared/membership-themes';
import * as z from 'zod';
import {
  actorVisibleSpacesPredicateSql,
  isOwnSpaceHere,
} from './actor-visible-spaces-sql';
import { roomTopic } from './space-room-topic';

const spaceParams = z.object({ spaceId: z.string().min(1) });

export const spaceByLink = defineQuery({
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

const ACCESS_RECHECK_MS = 30_000;

export const spaceTheme = defineQuery({
  name: 'spaceTheme',
  params: spaceParams,
  sampleParams: { spaceId: 'friday-games' },
  result: z.object({ theme: z.enum(MEMBERSHIP_THEMES) }),
  sources: ['spaces', 'spaces_users', ...ACCESS_SOURCES],
  entryChannel: ({ spaceId }) => [roomTopic(spaceId), 'system:client_config'],
  staleAfterMs: ACCESS_RECHECK_MS,
});
