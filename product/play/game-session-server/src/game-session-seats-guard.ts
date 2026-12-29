import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { MutationAuthorize } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  concernsOnlyActor,
  gameSessionSeatsNoteHolds,
  noteGameSessionSeatsArgs,
  noteGameSessionSeatsMutation,
} from '@product/game-session-app-module-shared/game-session-seats';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';

export function gameSessionSeatsGuard(
  rooms: Pick<RoomServicePort, 'read'>
): MutationAuthorize {
  return async (ctx) => {
    if (ctx.name !== noteGameSessionSeatsMutation.name) return;
    const note = noteGameSessionSeatsArgs.parse(ctx.args);
    if (concernsOnlyActor(note, ctx.env.actorId)) return;
    const games = GameSessionsAttr.from(
      await rooms.read(spaceRoomTopic(note.spaceId))
    );
    if (!gameSessionSeatsNoteHolds(note, games))
      throw new MutationError(
        'GAME_SESSION_SEATS_STALE',
        'The space has moved on from that game session.'
      );
  };
}
