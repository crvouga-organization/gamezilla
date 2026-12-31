import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  DecideMultiplayerGame,
  MATCH_NOT_IN_ROOM,
} from '@product/game-matchmaking-shared/match-intent';

const sendEmptyRoom: RoomServicePort['send'] = async (_topic, _id, payload) =>
  DecideMultiplayerGame.is(payload)
    ? {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.conflict,
          code: MATCH_NOT_IN_ROOM,
          reason: 'this game is unavailable',
        },
      }
    : { ok: true, state: {} };

export function emptyMatchRooms(
  read: RoomServicePort['read']
): RoomServicePort {
  return {
    read,
    send: sendEmptyRoom,
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => undefined,
  };
}
