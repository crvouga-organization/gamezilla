import type { RoomUpgradeContext } from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import {
  MATCH_GRANT_HEADER,
  MATCH_GRANT_QUERY_PARAM,
  verifyAndSeedMatchRoomGrant,
} from '@product/game-matchmaking-shared/match-grant';
import { MATCH_ROOM_MODULE } from '@product/game-matchmaking-shared/match-room';

export type MatchGrantWorkerEnv = {
  readonly AUTH_SECRET?: string;
};

function readMatchGrantToken(request: Request, url: URL): string | null {
  const fromHeader = request.headers.get(MATCH_GRANT_HEADER);
  if (fromHeader !== null) return fromHeader;
  return url.searchParams.get(MATCH_GRANT_QUERY_PARAM);
}

export async function handleMatchGrantUpgrade(
  ctx: RoomUpgradeContext<MatchGrantWorkerEnv>
): Promise<Response | null> {
  if (String(ctx.moduleName) !== MATCH_ROOM_MODULE) return null;
  const token = readMatchGrantToken(ctx.request, ctx.url);
  if (token === null) return null;
  const result = await verifyAndSeedMatchRoomGrant({
    token,
    secret: ctx.env.AUTH_SECRET,
    topic: ctx.topic,
    actorId: ctx.identityRaw,
    nowMs: ctx.nowMs,
    server: ctx.server,
  });
  if (!result.ok) {
    return Response.json({ error: 'invalid match grant' }, { status: 403 });
  }
  return null;
}
