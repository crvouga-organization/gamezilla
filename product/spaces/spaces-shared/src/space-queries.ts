import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import { ACCESS_SOURCES } from '@product/permissions-shared/access-facts';
import { APPEARANCE_THEMES } from '@product/permissions-shared/appearance-themes';
import * as z from 'zod';
import {
  actorVisibleSpacesPredicateSql,
  isOwnSpaceHere,
} from './actor-visible-spaces-sql';
import { roomTopic } from './space-room-topic';

const spaceParams = z.object({ spaceId: z.string().min(1) });

export function spaceThemeViewerSql(actorId: string) {
  return sql`LEFT JOIN spaces_users AS viewer
    ON viewer.space_id = s.id AND viewer.user_id = ${actorId}`;
}

export function spaceThemeHostSql(actorId: string) {
  return sql`CASE WHEN s.theme_host_id = s.host_account_id
    AND COALESCE(s.host_member_id, s.host_account_id) = s.theme_host_id
    AND (s.host_account_id = ${actorId} OR viewer.joined = ${true})
    THEN s.theme_host_id END AS theme_host_id`;
}

export function spaceDetailsSql(actorId: string) {
  return sql`SELECT s.id, s.title, s.host_id, s.created_at, s.stopped_at, s.ended_at, s.visibility, s.discoverable,
      s.host_account_id, s.host_member_id, s.deleted_at, ${spaceThemeHostSql(actorId)}
    FROM spaces AS s ${spaceThemeViewerSql(actorId)}`;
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
    const details = spaceDetailsSql(ctx.env.actorId);
    const rows = await ctx.db.query(sql`
      ${details} WHERE s.id = ${spaceId} AND s.visibility = 'public'
      UNION
      ${details} WHERE s.id = ${spaceId} AND ${visible}
      ORDER BY 1`);
    return { spaces: rows };
  },
});

const ACCESS_RECHECK_MS = 30_000;

export const spaceTheme = defineQuery({
  name: 'spaceTheme',
  params: spaceParams,
  sampleParams: { spaceId: 'friday-games' },
  result: z.object({ theme: z.enum(APPEARANCE_THEMES) }),
  sources: ['spaces', 'spaces_users', ...ACCESS_SOURCES],
  entryChannel: ({ spaceId }) => [roomTopic(spaceId), 'system:client_config'],
  staleAfterMs: ACCESS_RECHECK_MS,
});
