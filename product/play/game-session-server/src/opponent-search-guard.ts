import {
  isJoinResult,
  readReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import {
  type MutationAuthorize,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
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
import { liveSearchLimits } from '@product/game-matchmaking-shared/prepared-search-limits';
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

function isStandaloneFind(name: string, spaceId: unknown) {
  return name === findOpponentMutation.name && spaceId === undefined;
}

function prefetchFindOpponentGates(
  ctx: Parameters<MutationAuthorize>[0],
  person: string
): void {
  if (!isPlainArgs(ctx.args)) return;
  const args = ctx.args;
  if (
    ctx.name !== findOpponentMutation.name &&
    !(
      ctx.name === preparedOpponentSearchMutation.name &&
      args['phase'] === 'activate'
    )
  )
    return;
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
  if (isStandaloneFind(ctx.name, args['spaceId'])) {
    void readStandaloneDeviceControl(ctx.tx, person).catch(() => undefined);
  }
  if (typeof args['timeControl'] === 'string') {
    const pool = matchChoiceOf(args['timeControl'])?.ratingPool;
    if (pool !== undefined) {
      void readSearchRatingAhead(ctx.tx, person, pool).catch(() => undefined);
    }
  }
}

function unfinishedMultiplayer(
  ctx: Parameters<MutationAuthorize>[0],
  person: string
) {
  const games = new MultiplayerGameRepository(ctx.tx);
  if (ctx.serverNow === undefined) return games.unfinishedCount(person);
  const sinceMs = utcDayStartMs(ctx.serverNow().getTime());
  if (
    ctx.name === preparedOpponentSearchMutation.name &&
    isPlainArgs(ctx.args) &&
    ctx.args['phase'] === 'prepare'
  ) {
    return games
      .preparedSearchLimits(person, sinceMs)
      .then((limits) => limits.unfinished);
  }
  return readSearchGateGames(ctx.tx, person, sinceMs).then(
    (rows) =>
      rows.filter(
        (row) => row.outcome === 'ongoing' && !computerPlays(row, person)
      ).length
  );
}

export function opponentSearchGuard(
  rooms: Pick<RoomServicePort, 'read'>
): MutationAuthorize {
  return async (ctx) => {
    if (!SEARCH_MUTATIONS.has(ctx.name)) return;
    const person = ctx.env.actorId;
    prefetchFindOpponentGates(ctx, person);
    const [multiplayer, gameSessions] = await Promise.all([
      unfinishedMultiplayer(ctx, person),
      activeGameSessionsOf(ctx.tx, rooms, person),
    ]);
    try {
      await requireUnfinishedGamesInMutation(ctx, {
        multiplayer,
        gameSessions,
      });
    } catch (error) {
      if (
        !(error instanceof MutationError) ||
        error.code !== 'limit_reached' ||
        ctx.env.rooms === undefined ||
        ctx.env.serverNow === undefined ||
        multiplayer === 0
      )
        throw error;
      const sinceMs = utcDayStartMs(ctx.serverNow().getTime());
      const { unfinished } = await liveSearchLimits(ctx, sinceMs);
      await requireUnfinishedGamesInMutation(ctx, {
        multiplayer: unfinished,
        gameSessions,
      });
    }
  };
}
