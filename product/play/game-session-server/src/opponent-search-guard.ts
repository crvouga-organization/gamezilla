import {
  findNewOpponentMutation,
  findOpponentMutation,
} from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { activeGameSessionsOf } from '@product/game-session-app-module-shared/game-session-participation';
import { requireUnfinishedGamesInMutation } from '@product/permissions-shared/unfinished-games-permission';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { MutationAuthorize } from '@platform/sync-engine-shared/mutations-types';

const SEARCH_MUTATIONS: ReadonlySet<string> = new Set([
  findOpponentMutation.name,
  findNewOpponentMutation.name,
]);

export function opponentSearchGuard(
  rooms: Pick<RoomServicePort, 'read'>
): MutationAuthorize {
  return async (ctx) => {
    if (!SEARCH_MUTATIONS.has(ctx.name)) return;
    const person = ctx.env.actorId;
    const [multiplayer, gameSessions] = await Promise.all([
      new MultiplayerGameRepository(ctx.tx).unfinishedCount(person),
      activeGameSessionsOf(ctx.tx, rooms, person),
    ]);
    await requireUnfinishedGamesInMutation(ctx, { multiplayer, gameSessions });
  };
}
