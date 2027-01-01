import {
  isJoinResult,
  readReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { MutationAuthorize } from '@platform/sync-engine-shared/mutations-types';
import {
  findNewOpponentMutation,
  findOpponentMutation,
} from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { matchChoiceOf } from '@product/game-matchmaking-shared/match-choice';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import { readStandaloneDeviceControl } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  readAlreadyLooking,
  readSearchRatingAhead,
} from '@product/game-matchmaking-shared/opponent-search';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  readSearchGateGames,
  utcDayStartMs,
} from '@product/game-matchmaking-shared/reconcile-live-games';
import { activeGameSessionsOf } from '@product/game-session-app-module-shared/game-session-participation';
import { prefetchMultiplayerTopics } from '@product/match-projection-shared/multiplayer-topics';
import { requireUnfinishedGamesInMutation } from '@product/permissions-shared/unfinished-games-permission';

const SEARCH_MUTATIONS: ReadonlySet<string> = new Set([
  findOpponentMutation.name,
  findNewOpponentMutation.name,
  preparedOpponentSearchMutation.name,
]);

function isPlainArgs(
  value: unknown
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function prefetchFindOpponentGates(
  ctx: Parameters<MutationAuthorize>[0],
  person: string
): void {
  if (ctx.name !== findOpponentMutation.name || !isPlainArgs(ctx.args)) return;
  const args = ctx.args;
  void prefetchMultiplayerTopics(ctx.tx, [person]).catch(() => undefined);
  if (typeof args['requestId'] === 'string' && args['requestId'].length > 0) {
    void readReceipt(
      ctx.tx,
      { ownerId: person, requestId: args['requestId'] },
      'begin',
      isJoinResult
    ).catch(() => undefined);
  }
  void readAlreadyLooking(ctx.tx, person).catch(() => undefined);
  if (args['spaceId'] === undefined) {
    void readStandaloneDeviceControl(ctx.tx, person).catch(() => undefined);
  }
  if (typeof args['timeControl'] === 'string') {
    const pool = matchChoiceOf(args['timeControl'])?.ratingPool;
    if (pool !== undefined) {
      void readSearchRatingAhead(ctx.tx, person, pool).catch(() => undefined);
    }
  }
}

export function opponentSearchGuard(
  rooms: Pick<RoomServicePort, 'read'>
): MutationAuthorize {
  return async (ctx) => {
    if (!SEARCH_MUTATIONS.has(ctx.name)) return;
    const person = ctx.env.actorId;
    const serverNow = ctx.serverNow;
    prefetchFindOpponentGates(ctx, person);
    const multiplayerP =
      serverNow !== undefined
        ? readSearchGateGames(
            ctx.tx,
            person,
            utcDayStartMs(serverNow().getTime())
          ).then(
            (rows) =>
              rows.filter(
                (row) =>
                  row.outcome === 'ongoing' && !computerPlays(row, person)
              ).length
          )
        : new MultiplayerGameRepository(ctx.tx).unfinishedCount(person);
    const [multiplayer, gameSessions] = await Promise.all([
      multiplayerP,
      activeGameSessionsOf(ctx.tx, rooms, person),
    ]);
    await requireUnfinishedGamesInMutation(ctx, { multiplayer, gameSessions });
  };
}
