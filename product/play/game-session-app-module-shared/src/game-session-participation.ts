import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { readActiveGameSpaces } from '@product/game-matchmaking-shared/multiplayer-space-access';
import {
  GameSessionsAttr,
  gameSessionActiveParticipant,
} from '@product/game-session-shared/game-session-state';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';

export async function activeGameSessionsOf(
  tx: Pick<MutationDb, 'query'>,
  rooms: Pick<RoomServicePort, 'read'>,
  person: string
): Promise<number> {
  const spaces = await readActiveGameSpaces(tx, person);
  let active = 0;
  for (const space of spaces) {
    const games = GameSessionsAttr.from(
      await rooms.read(spaceRoomTopic(space.id))
    );
    if (gameSessionActiveParticipant(games, person)) active += 1;
  }
  return active;
}
