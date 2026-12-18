import { MULTIPLAYER_GAME_COLUMNS } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  matchIdForSearch,
  rematchIdForGame,
} from '@libs/game-matchmaking-shared-ts/match-handoff';
import {
  MATCH_ROOM_MODULE,
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { decideGrantsOnServer } from '@libs/permissions-server-ts/decide-on-server';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { spaceRoomMembershipChanged } from '@libs/spaces-shared-ts/space-withdrawal';
import { storedSpacePresence } from '@libs/spaces-shared-ts/stored-space-presence';
import type { RoomGrantsCtx } from '@libs/sub-shared-ts/server';
import {
  defineOutboxPassOn,
  type OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import sql, { idents } from '@pkgs/sql-root-shared-ts/sql';

export async function multiplayerRoomGrants(
  ctx: RoomGrantsCtx
): Promise<readonly string[]> {
  if (!ctx.topic.startsWith(`${MATCH_ROOM_MODULE}:`)) return [];
  const gameId = ctx.topic.slice(MATCH_ROOM_MODULE.length + 1);
  const spaces = await ctx.db.query(sql<{
    id: string;
  }>`SELECT s.id FROM spaces AS s
    JOIN chess_multiplayer_players AS p ON p.owner_id = s.host_member_id
    WHERE p.game_id = ${gameId} AND p.deleted_at IS NULL AND s.deleted_at IS NULL AND s.stopped_at IS NULL AND s.ended_at IS NULL`);
  for (const space of spaces) {
    const spacePresence = await storedSpacePresence(
      ctx.db,
      space.id,
      ctx.actor
    );
    const grants = await decideGrantsOnServer(ctx.db, {
      actor: ctx.actor,
      keys: [PERMISSION.gameMultiplayerWatch, PERMISSION.gameMultiplayerPlay],
      nowMs: ctx.nowMs,
      scope: { spacePresence },
    });
    if (grants.includes(PERMISSION.gameMultiplayerWatch)) return grants;
  }
  return [];
}

async function openMatchRooms(
  rooms: RoomServicePort,
  gameIds: readonly string[]
): Promise<void> {
  await Promise.all(gameIds.map((id) => rooms.read(matchRoomTopic(id))));
}

export async function openWaitingMatchRooms(
  rooms: RoomServicePort,
  searchIds: readonly string[]
): Promise<void> {
  await openMatchRooms(rooms, searchIds.map(matchIdForSearch));
}

export function registerMatchRoomConsumers(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort
): void {
  registry.register(
    defineOutboxPassOn({
      id: 'chess.match-room-state',
      on: MultiplayerGameChanged,
      passOn: async (ctx, game) => {
        const rows = await ctx.db.query(sql<
          typeof game
        >`SELECT ${idents(MULTIPLAYER_GAME_COLUMNS)}
          FROM chess_multiplayer_games WHERE id = ${game.id} AND deleted_at IS NULL`);
        const current = rows[0];
        if (current === undefined) return;
        const receipt = await rooms.send(
          matchRoomTopic(game.id),
          `match:${ctx.createId()}`,
          MultiplayerGameChanged(current)
        );
        if (!receipt.ok)
          throw new Error('matched room refused its SQL projection');
        if (!current.rematch_offer_by) return;
        const offered = rematchIdForGame(current.id);
        return { afterCommit: () => openMatchRooms(rooms, [offered]) };
      },
    })
  );
  registry.register(
    defineOutboxPassOn({
      id: 'chess.match-room-membership',
      on: spaceRoomMembershipChanged,
      passOn: async (ctx, change) => {
        if (change.change === 'joined') return;
        const games = await ctx.db.query(sql<{
          game_id: string;
        }>`SELECT p.game_id FROM chess_multiplayer_players AS p
        JOIN spaces AS s ON s.host_member_id = p.owner_id
        JOIN chess_multiplayer_games AS g ON g.id = p.game_id
        WHERE s.id = ${change.spaceId}
          AND p.deleted_at IS NULL
          AND g.deleted_at IS NULL
          AND g.outcome <> ${'aborted'}`);
        await Promise.all(
          games.map((game) =>
            rooms.disconnect(
              matchRoomTopic(game.game_id),
              change.change === 'ended' ? null : change.memberId
            )
          )
        );
      },
    })
  );
}
