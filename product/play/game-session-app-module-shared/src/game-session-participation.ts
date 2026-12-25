import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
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
  const spaces = await tx.query(sql<{ readonly id: string }>`
    WITH active_spaces AS (
      SELECT s.id
      FROM spaces s
      WHERE s.host_member_id = ${person}
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
      UNION
      SELECT s.id
      FROM spaces_users u
      INNER JOIN spaces s ON s.id = u.space_id
      WHERE u.user_id = ${person}
        AND u.deleted_at IS NULL
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
    )
    SELECT active_spaces.id
    FROM active_spaces
    ORDER BY active_spaces.id
  `);
  let active = 0;
  for (const space of spaces) {
    const games = GameSessionsAttr.from(
      await rooms.read(spaceRoomTopic(space.id))
    );
    if (gameSessionActiveParticipant(games, person)) active += 1;
  }
  return active;
}
