import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  DecideMultiplayerGame,
  MATCH_NOT_IN_ROOM,
} from '@product/game-matchmaking-shared/match-intent';
import {
  MATCH_PRESENCE_KEY,
  type MatchPresence,
} from '@product/game-matchmaking-shared/match-presence';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';

export function roomsWith(presence: MatchPresence): RoomServicePort {
  return {
    read: async (topic) =>
      topic === matchRoomTopic('pair')
        ? { [MATCH_PRESENCE_KEY]: presence }
        : {},
    hasAuthority: async () => false,
    send: async (_topic, _id, payload) =>
      DecideMultiplayerGame.is(payload)
        ? {
            ok: false,
            error: {
              type: ROOM_ERROR_TYPE.conflict,
              code: MATCH_NOT_IN_ROOM,
              reason: 'this game is unavailable',
            },
          }
        : { ok: true, state: {} },
    setAvailability: async () => undefined,
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => undefined,
  };
}
