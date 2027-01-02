import type { ObjectStore } from '@platform/object-store-shared/interface';
import { roomsWithKept } from '@platform/room-server/kept-rooms';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  keptSessionId,
  sessionsWorthKeeping,
} from '@product/game-session-app-module-shared/finished-sessions';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';

export type FinishedGamesLostSource = {
  readonly harness: {
    readonly serverSql: { readonly sqlClient: SqlClient };
    readonly server: { readonly blob?: ObjectStore };
    readonly roomNode: { readonly services: RoomServicePort };
  };
};

export async function readFinishedGamesLost({
  harness: { serverSql, server, roomNode },
}: FinishedGamesLostSource): Promise<readonly string[]> {
  const db = serverSql.sqlClient;
  const rooms = roomsWithKept(roomNode.services, server.blob);
  const [stopped, legacy, compact] = await Promise.all([
    db.query(
      sql<{
        readonly id: string;
      }>`SELECT id FROM spaces WHERE stopped_at IS NOT NULL ORDER BY id`
    ),
    db.query(
      sql<{ readonly id: string }>`SELECT id FROM game_finished_sessions`
    ),
    db.query(sql<{ readonly id: string }>`SELECT id FROM match_history`),
  ]);
  // Known games are kept as one compact match_history row, not a legacy
  // game_finished_sessions row, so both stores count as kept.
  const kept = new Set([...legacy, ...compact].map(({ id }) => id));
  const played = await Promise.all(
    stopped.map(async ({ id }) => {
      const games = GameSessionsAttr.from(await rooms.read(spaceRoomTopic(id)));
      return sessionsWorthKeeping(games).map((game) => keptSessionId(id, game));
    })
  );
  return played.flat().filter((id) => !kept.has(id));
}
