import type { RoomGrantsCtx } from '@product/app-module-shared/server';
import {
  decideGrantsOnServer,
  readAccessAhead,
} from '@product/permissions-server/decide-on-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { SPACE_ROOM_GRANT_KEYS } from '@product/spaces-shared/space-room-authorize';
import { storedSpaceJoinScope } from '@product/spaces-shared/stored-space-join-scope';

const SPACE_ROOM_TOPIC_PREFIX = 'space:';

export function spaceIdOf(topic: string): string | null {
  if (!topic.startsWith(SPACE_ROOM_TOPIC_PREFIX)) return null;
  const spaceId = topic.slice(SPACE_ROOM_TOPIC_PREFIX.length);
  return spaceId.length > 0 ? spaceId : null;
}

export async function spaceRoomGrants(
  ctx: RoomGrantsCtx
): Promise<readonly string[]> {
  const spaceId = spaceIdOf(ctx.topic);
  if (spaceId === null) return [];
  readAccessAhead(ctx.db, ctx);
  const joinScope = await storedSpaceJoinScope(ctx.db, spaceId, ctx.actor);
  return decideGrantsOnServer(ctx.db, {
    actor: ctx.actor,
    keys: [
      ...(joinScope === null ? [] : [PERMISSION.spacesJoin]),
      ...SPACE_ROOM_GRANT_KEYS,
    ],
    nowMs: ctx.nowMs,
    scope: joinScope ?? { spacePresence: null },
  });
}
