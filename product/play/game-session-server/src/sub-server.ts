import {
  deleteEarlierSearches,
  EARLIER_SEARCH_TABLES,
  readEarlierSearchIds,
} from '@platform/matchmaking-sql-shared/earlier-searches';
import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { OutboxConsumerCtx } from '@platform/outbox-shared/types';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { RoomGrantsCtx } from '@product/app-module-shared/server';
import { defineSubServer } from '@product/app-module-shared/server';
import {
  FORMATION_WAITING_LIMIT,
  readWaitingSearches,
  scheduleFormationRetry,
  scheduleFormationRetryFor,
} from '@product/game-matchmaking-shared/formation-retry';
import { formGameMatches } from '@product/game-matchmaking-shared/match-handoff';
import { MultiplayerDeadline } from '@product/game-matchmaking-shared/multiplayer-deadline';
import {
  OpponentRequested,
  OpponentRetryDue,
} from '@product/game-matchmaking-shared/opponent-requested';
import { MULTIPLAYER_TELEMETRY } from '@product/game-matchmaking-shared/telemetry';
import {
  prepareSettleDueGame,
  settleDueGame,
} from '@product/game-matchmaking-upkeep-shared/settle-due-game';
import { GAME_SESSION_GRANT_KEYS } from '@product/game-session-shared/game-session-permissions';
import { projectSettledGameRow } from '@product/match-projection-shared/settled-game-projection';
import { registerSettledGameProjection } from '@product/match-projection-shared/topic-map';
import { decideGrantsOnServer } from '@product/permissions-server/decide-on-server';
import { storedSpacePresence } from '@product/space-membership-shared/stored-space-presence';
import { keepFinishedSessionsConsumer } from './kept-sessions-consumer';
import { matchmakingStatsRunner } from './matchmaking-stats-runner';
import { createMultiplayerAvailabilityConsumer } from './multiplayer-availability-consumer';
import {
  createMultiplayerNoticesConsumer,
  registerMultiplayerNoticeActions,
} from './multiplayer-notices-consumer';
import {
  applyMatchSeedGrant,
  issueMatchSeedGrant,
  multiplayerRoomGrants,
  registerMatchRoomConsumers,
  reseedEmptyMatchRoom,
} from './multiplayer-room-server';
import { createMultiplayerTurnReminderConsumer } from './multiplayer-turn-reminder-consumer';
import { opponentSearchGuard } from './opponent-search-guard';
import { profileMatchRunners } from './profile-match-runners';
import { matchWatchServer } from './watch-match';

export { registerChessHistoryCodecLoader } from '@product/match-history-shared/match-history-codec-registry';

async function gameSessionRoomGrants(
  ctx: RoomGrantsCtx
): Promise<readonly string[]> {
  if (!ctx.topic.startsWith('space:')) return [];
  const presence = await storedSpacePresence(
    ctx.db,
    ctx.topic.slice('space:'.length),
    ctx.actor
  );
  return decideGrantsOnServer(ctx.db, {
    actor: ctx.actor,
    keys: GAME_SESSION_GRANT_KEYS,
    nowMs: ctx.nowMs,
    scope: { spacePresence: presence },
  });
}

async function formWaitingMatches(
  ctx: OutboxConsumerCtx,
  rules: TurnGames,
  forgetOwnerId?: string
) {
  const nowMs = ctx.clock.now();
  const expired: string[] = [];
  const earlierIdsP =
    forgetOwnerId === undefined
      ? Promise.resolve<readonly string[]>([])
      : readEarlierSearchIds(ctx.tx, forgetOwnerId);
  void earlierIdsP.catch(() => undefined);
  let ranForget: Promise<unknown> | undefined;
  const forgetIn = (tx: OutboxConsumerCtx['tx']) => {
    if (forgetOwnerId === undefined) return Promise.resolve();
    ranForget ??= earlierIdsP.then((ids) =>
      deleteEarlierSearches(tx, { ownerId: forgetOwnerId, nowMs, ids })
    );
    return ranForget;
  };
  const [ids, initialWaiting] = await Promise.all([
    formGameMatches(
      ctx.tx,
      {
        nowMs,
        serverNow: () => new Date(nowMs),
        createId: ctx.createId,
        onExpired: (owners) => expired.push(...owners),
        ...(forgetOwnerId === undefined ? {} : { duringWrites: forgetIn }),
      },
      rules
    ),
    readWaitingSearches(ctx.tx),
  ]);
  const handled = new Set([...ids, ...expired]);
  const remaining = initialWaiting.filter(
    (search) => !handled.has(search.owner_id)
  );
  const trailing: Promise<unknown>[] = [];
  if (ranForget !== undefined) trailing.push(ranForget);
  else if (forgetOwnerId !== undefined) trailing.push(forgetIn(ctx.tx));
  if (remaining.length > 0) {
    trailing.push(scheduleFormationRetryFor(ctx.tx, nowMs, remaining));
  } else if (initialWaiting.length >= FORMATION_WAITING_LIMIT) {
    trailing.push(scheduleFormationRetry(ctx.tx, nowMs));
  }
  await Promise.allSettled(trailing);
  await Promise.all(trailing);
  return {
    notifyUserIds: [...ids, ...expired],
  };
}

function formOpponentMatchConsumer(rules: TurnGames) {
  return defineOutboxConsumer({
    id: 'chess.form-opponent-match',
    on: OpponentRequested,
    erases: EARLIER_SEARCH_TABLES,
    handler: (ctx, { ownerId }) => formWaitingMatches(ctx, rules, ownerId),
  });
}

function retryOpponentMatchConsumer(rules: TurnGames) {
  return defineOutboxConsumer({
    id: 'chess.retry-opponent-match',
    on: OpponentRetryDue,
    delivery: 'background',
    handler: (ctx) => formWaitingMatches(ctx, rules),
  });
}

function settleMultiplayerDeadlineConsumer(
  rules: TurnGames,
  rooms: RoomServicePort
) {
  return defineOutboxConsumer({
    id: 'chess.settle-multiplayer-deadline',
    on: MultiplayerDeadline,
    delivery: 'background',
    prepare(ctx, payload) {
      return prepareSettleDueGame(
        ctx.db,
        {
          gameId: payload.gameId,
          nowMs: ctx.clock.now(),
        },
        rules,
        rooms
      );
    },
    async handler(ctx, payload, prepared) {
      const ids = await settleDueGame(
        ctx.tx,
        {
          gameId: payload.gameId,
          nowMs: ctx.clock.now(),
          serverNow: () => new Date(ctx.clock.now()),
          createId: ctx.createId,
          prepared,
        },
        rules,
        rooms
      );
      return { notifyUserIds: ids };
    },
  });
}

export function createGameSessionServer(
  rooms: RoomServicePort,
  rules: TurnGames
) {
  registerSettledGameProjection(projectSettledGameRow);
  return defineSubServer({
    telemetryEvents: MULTIPLAYER_TELEMETRY,
    name: 'game-session',
    subs: [matchWatchServer(rooms)],
    queryRunners: [
      matchmakingStatsRunner(rules),
      ...profileMatchRunners(rules),
    ],
    roomGrants: async (ctx) => [
      ...(await gameSessionRoomGrants(ctx)),
      ...(await multiplayerRoomGrants(ctx)),
    ],
    roomAdmitted: reseedEmptyMatchRoom(rooms),
    roomSeedGrant: issueMatchSeedGrant,
    applyRoomSeedGrant: applyMatchSeedGrant,
    authorizeMutation: opponentSearchGuard(rooms),
    register: registerMultiplayerNoticeActions,
    registerOutbox(registry) {
      registerMatchRoomConsumers(registry, rooms);
      registry.register(
        keepFinishedSessionsConsumer(() => Promise.resolve(rules), rooms)
      );
      registry.register(createMultiplayerNoticesConsumer(rules));
      registry.register(createMultiplayerTurnReminderConsumer(rules));
      registry.register(createMultiplayerAvailabilityConsumer(rules));
      registry.register(formOpponentMatchConsumer(rules));
      registry.register(retryOpponentMatchConsumer(rules));
      registry.register(settleMultiplayerDeadlineConsumer(rules, rooms));
    },
  });
}
