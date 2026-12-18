import {
  GameSessionsAttr,
  gameSessionActiveParticipant,
} from '@libs/game-session-shared-ts/game-session-state';
import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';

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
