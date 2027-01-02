import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { defineSubServer } from '@product/app-module-shared/server';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import { appAuth } from '@product/auth-shared/auth-context';
import {
  matchRoomGame,
  matchRoomGameSchema,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { Hono } from 'hono';

const publicBoard = matchRoomGameSchema.pick({
  id: true,
  white_id: true,
  black_id: true,
  red_id: true,
  blue_id: true,
  fen: true,
  pgn: true,
  revision: true,
  turn: true,
  outcome: true,
  winners: true,
  reason: true,
  time_control: true,
  white_ms: true,
  black_ms: true,
  red_ms: true,
  blue_ms: true,
  clock_at_ms: true,
  paused_at_ms: true,
  turn_due_ms: true,
  turn_due_revision: true,
  setup_ready: true,
  stakes: true,
  stand_ins: true,
  seat_changes: true,
  turn_times: true,
  white_rating: true,
  black_rating: true,
  red_rating: true,
  blue_rating: true,
  white_rating_diff: true,
  black_rating_diff: true,
  red_rating_diff: true,
  blue_rating_diff: true,
});

async function finishedWatchedBoard(
  saved: Record<string, unknown> & {
    readonly pgn: string;
    readonly fen: string;
    readonly mh_p?: unknown;
  }
) {
  if ((saved.pgn === '' || saved.fen === '') && saved.mh_p != null) {
    const { hydrateArchivedGameRowsAsync } = await import(
      '@product/match-history-shared/match-history-archive'
    );
    const [hydrated] = await hydrateArchivedGameRowsAsync([saved]);
    return publicBoard.parse(hydrated);
  }
  return publicBoard.parse(saved);
}

export async function watchedPosition(
  db: Pick<SqlClient, 'query'>,
  rooms: Pick<RoomServicePort, 'read'>,
  {
    spaceId,
    viewer,
    gameId,
  }: { spaceId: string; viewer: string; gameId: string }
) {
  const { matchAudienceSql } = await import(
    '@product/game-matchmaking-shared/match-audience'
  );
  const [saved] = await db.query(matchAudienceSql(spaceId, viewer));
  if (
    !saved ||
    saved.admitted !== 1 ||
    saved.id !== gameId ||
    multiplayerSideOf(saved, viewer) !== null
  )
    return null;
  if (saved.outcome !== 'ongoing') return finishedWatchedBoard(saved);
  const current = matchRoomGame(await rooms.read(matchRoomTopic(saved.id)));
  return publicBoard.parse(
    current?.id === saved.id && current.revision >= saved.revision
      ? current
      : saved
  );
}

function watchMatchRoutes(deps: {
  readonly getDb: () => Pick<SqlClient, 'query'>;
  readonly identify: (request: Request) => Promise<string | null>;
  readonly rooms: Pick<RoomServicePort, 'read'>;
}) {
  return new Hono().get('/watch-match', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const { space, game } = c.req.query();
    if (
      c.req.header('Upgrade') ||
      !space ||
      !game ||
      space.length > 256 ||
      game.length > 256
    )
      return c.body(null, 400);
    const viewer = await deps.identify(c.req.raw);
    if (!viewer) return c.body(null, 401);
    const board = await watchedPosition(deps.getDb(), deps.rooms, {
      spaceId: space,
      viewer,
      gameId: game,
    });
    return board === null ? c.body(null, 403) : c.json(board);
  });
}

export function matchWatchServer(rooms: Pick<RoomServicePort, 'read'>) {
  return defineSubServer({
    name: 'match-watch',
    routes: ({ getSqlClient }) =>
      watchMatchRoutes({
        getDb: getSqlClient,
        rooms,
        identify: async (request) => {
          const { sqlClient, sessionAuth } = requireRequestStore();
          const actor = appAuth(
            await sessionAuth.resolveAuthContext(sqlClient, request)
          );
          return actor?.accountId ?? null;
        },
      }),
  });
}
