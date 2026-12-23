import { GAME_SESSION_GRANT_KEYS } from '@libs/game-session-shared-ts/game-session-permissions';
import { decideGrantsOnServer } from '@libs/permissions-server-ts/decide-on-server';
import { spaceRoomGrants } from '@libs/spaces-server-ts/space-room-grants';
import { storedSpacePresence } from '@libs/spaces-shared-ts/stored-space-presence';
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
