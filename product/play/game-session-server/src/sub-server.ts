import {
  EARLIER_SEARCH_TABLES,
  forgetEarlierSearches,
} from '@platform/matchmaking-sql-shared/earlier-searches';
import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { OutboxConsumerCtx } from '@platform/outbox-shared/types';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { RoomGrantsCtx } from '@product/app-module-shared/server';
import { defineSubServer } from '@product/app-module-shared/server';
import {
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
  multiplayerRoomGrants,
  openWaitingMatchRooms,
  registerMatchRoomConsumers,
} from './multiplayer-room-server';
import { createMultiplayerTurnReminderConsumer } from './multiplayer-turn-reminder-consumer';
import { opponentSearchGuard } from './opponent-search-guard';
import { profileMatchRunners } from './profile-match-runners';
import { matchWatchServer } from './watch-match';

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
  rooms: RoomServicePort
) {
  const expired: string[] = [];
  let waiting: readonly string[] = [];
  let retry: Promise<readonly string[]> | undefined;
  const [ids, initialWaiting] = await Promise.all([
    formGameMatches(
      ctx.tx,
      {
        nowMs: ctx.clock.now(),
        serverNow: () => new Date(ctx.clock.now()),
        createId: ctx.createId,
        onExpired: (owners) => expired.push(...owners),
        duringWrites: (tx) => {
          retry ??= scheduleFormationRetry(tx, ctx.clock.now());
          return retry.then((searchIds) => {
            waiting = searchIds;
          });
        },
      },
      rules
    ),
    readWaitingSearches(ctx.tx),
  ]);
  waiting =
    retry !== undefined
      ? await retry
      : expired.length
        ? await scheduleFormationRetry(ctx.tx, ctx.clock.now())
        : await scheduleFormationRetryFor(
            ctx.tx,
            ctx.clock.now(),
            initialWaiting
          );
  return {
    notifyUserIds: [...ids, ...expired],
    afterCommit: () => openWaitingMatchRooms(rooms, waiting),
  };
}

function formOpponentMatchConsumer(rules: TurnGames, rooms: RoomServicePort) {
  return defineOutboxConsumer({
    id: 'chess.form-opponent-match',
    on: OpponentRequested,
    erases: EARLIER_SEARCH_TABLES,
    async handler(ctx, { ownerId }) {
      const nowMs = ctx.clock.now();
      const forming = formWaitingMatches(ctx, rules, rooms);
      const forgetting = forgetEarlierSearches(ctx.tx, { ownerId, nowMs });
      await Promise.allSettled([forming, forgetting]);
      await forgetting;
      return forming;
    },
  });
}

function retryOpponentMatchConsumer(rules: TurnGames, rooms: RoomServicePort) {
  return defineOutboxConsumer({
    id: 'chess.retry-opponent-match',
    on: OpponentRetryDue,
    delivery: 'background',
    handler: (ctx) => formWaitingMatches(ctx, rules, rooms),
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
      registry.register(formOpponentMatchConsumer(rules, rooms));
      registry.register(retryOpponentMatchConsumer(rules, rooms));
      registry.register(settleMultiplayerDeadlineConsumer(rules, rooms));
    },
  });
}
