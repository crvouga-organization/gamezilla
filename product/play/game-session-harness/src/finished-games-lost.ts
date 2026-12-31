import { roomsWithKept } from '@platform/room-server/kept-rooms';
import sql from '@platform/sql-shared/sql';
import {
  keptSessionId,
  sessionsWorthKeeping,
} from '@product/game-session-app-module-shared/finished-sessions';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import type { ProductHarness } from '@product/test-world-harness/harness';

export async function readFinishedGamesLost({
  harness: { serverSql, server, roomNode },
}: ProductHarness): Promise<readonly string[]> {
  const db = serverSql.sqlClient;
  const rooms = roomsWithKept(roomNode.services, server.blob);
  const [stopped, rows] = await Promise.all([
    db.query(
      sql<{
        readonly id: string;
      }>`SELECT id FROM spaces WHERE stopped_at IS NOT NULL ORDER BY id`
    ),
    db.query(
      sql<{ readonly id: string }>`SELECT id FROM game_finished_sessions`
    ),
  ]);
  const kept = new Set(rows.map(({ id }) => id));
  const played = await Promise.all(
    stopped.map(async ({ id }) => {
      const games = GameSessionsAttr.from(await rooms.read(spaceRoomTopic(id)));
      return sessionsWorthKeeping(games).map((game) => keptSessionId(id, game));
    })
  );
  return played.flat().filter((id) => !kept.has(id));
}
