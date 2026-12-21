import { findNewOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-new-opponent-mutation';
import { findOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-opponent-mutation';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import { activeGameSessionsOf } from '@libs/game-session-sub-shared-ts/game-session-participation';
import { requireUnfinishedGamesInMutation } from '@libs/permissions-shared-ts/unfinished-games-permission';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { MutationAuthorize } from '@pkgs/sync-engine-shared-ts/mutations-types';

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
