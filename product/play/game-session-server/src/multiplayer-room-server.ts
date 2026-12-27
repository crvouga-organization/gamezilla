import {
  defineOutboxConsumer,
  defineOutboxPassOn,
  type OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import type { RoomGrantsCtx } from '@product/app-module-shared/server';
import {
  matchIdForSearch,
  rematchIdForGame,
} from '@product/game-matchmaking-shared/durable-names';
import {
  MATCH_ROOM_MODULE,
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { endSpaceSearches } from '@product/game-matchmaking-shared/search-projection';
import { decideGrantsOnServer } from '@product/permissions-server/decide-on-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';
import { storedSpacePresence } from '@product/spaces-shared/stored-space-presence';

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
  const grantLists = await Promise.all(
    spaces.map(async (space) => {
      const spacePresence = await storedSpacePresence(
        ctx.db,
        space.id,
        ctx.actor
      );
      return decideGrantsOnServer(ctx.db, {
        actor: ctx.actor,
        keys: [PERMISSION.gameMultiplayerWatch, PERMISSION.gameMultiplayerPlay],
        nowMs: ctx.nowMs,
        scope: { spacePresence },
      });
    })
  );
  return (
    grantLists.find((grants) =>
      grants.includes(PERMISSION.gameMultiplayerWatch)
    ) ?? []
  );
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

const endSpaceSearchesConsumer = defineOutboxConsumer({
  id: 'chess.end-space-searches',
  on: spaceRoomMembershipChanged,
  async handler(ctx, change) {
    if (change.change === 'joined') return {};
    return {
      notifyUserIds: await endSpaceSearches(
        ctx.tx,
        change.spaceId,
        change.change === 'left' ? change.memberId : null,
        ctx.clock.now()
      ),
    };
  },
});

export function registerMatchRoomConsumers(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort
): void {
  registry.register(
    defineOutboxPassOn({
      id: 'chess.match-room-state',
      on: MultiplayerGameChanged,
      passOn: async ({ eventId }, game) => {
        if (!eventId) throw new Error('Missing match publication identity');
        const receipt = await rooms.send(
          matchRoomTopic(game.id),
          `match-publication:${eventId}`,
          MultiplayerGameChanged(game)
        );
        if (!receipt.ok)
          throw new Error('matched room refused its SQL projection');
        if (!game.rematch_offer_by) return;
        const offered = rematchIdForGame(game.id);
        return { afterCommit: () => openMatchRooms(rooms, [offered]) };
      },
    })
  );
  registry.register(endSpaceSearchesConsumer);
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
