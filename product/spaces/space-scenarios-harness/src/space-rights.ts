import { GAME_SESSION_GRANT_KEYS } from '@product/game-session-shared/game-session-permissions';
import { decideGrantsOnServer } from '@product/permissions-server/decide-on-server';
import { storedSpacePresence } from '@product/space-membership-shared/stored-space-presence';
import { spaceRoomGrants } from '@product/spaces-server/space-room-grants';
import { SPACE_ID } from './space-people';

export type RoomRights = typeof spaceRoomGrants;

const gameRights: RoomRights = async ({ db, actor, nowMs }) =>
  decideGrantsOnServer(db, {
    actor,
    keys: GAME_SESSION_GRANT_KEYS,
    nowMs,
    scope: { spacePresence: await storedSpacePresence(db, SPACE_ID, actor) },
  });

export const roomRights: RoomRights = async (ctx) => [
  ...(await spaceRoomGrants(ctx)),
  ...(await gameRights(ctx)),
];
