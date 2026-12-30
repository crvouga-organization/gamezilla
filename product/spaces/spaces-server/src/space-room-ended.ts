import sql from '@platform/sql-shared/sql';
import type { RoomGrantsCtx } from '@product/app-module-shared/server';
import { actorVisibleSpacesPredicateSql } from '@product/spaces-shared/actor-visible-spaces-sql';
import { spaceIdOf } from './space-room-grants';

export async function spaceRoomEnded(ctx: RoomGrantsCtx): Promise<boolean> {
  const spaceId = spaceIdOf(ctx.topic);
  if (spaceId === null) return false;
  const stopped = await ctx.db.query(sql<{ readonly id: string }>`
    SELECT id
    FROM spaces AS s
    WHERE id = ${spaceId}
      AND deleted_at IS NULL
      AND (stopped_at IS NOT NULL OR ended_at IS NOT NULL)
      AND (
        visibility = ${'public'}
        OR ${actorVisibleSpacesPredicateSql(ctx.actor.memberId)}
      )
    ORDER BY id
    LIMIT 1
  `);
  return stopped.length > 0;
}
