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
import { endSpaceSearches } from '@product/game-matchmaking-shared/search-projection';
import { MULTIPLAYER_TELEMETRY } from '@product/game-matchmaking-shared/telemetry';
import {
  prepareSettleDueGame,
  settleDueGame,
} from '@product/game-matchmaking-upkeep-shared/settle-due-game';
import { GAME_SESSION_GRANT_KEYS } from '@product/game-session-shared/game-session-permissions';
import { decideGrantsOnServer } from '@product/permissions-server/decide-on-server';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';
import { storedSpacePresence } from '@product/spaces-shared/stored-space-presence';
import { gameSessionSeatsGuard } from './game-session-seats-guard';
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
    handler: (ctx) => formWaitingMatches(ctx, rules, rooms),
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
    queryRunners: [
      matchmakingStatsRunner(rules),
      ...profileMatchRunners(rules),
    ],
    roomGrants: async (ctx) => [
      ...(await gameSessionRoomGrants(ctx)),
      ...(await multiplayerRoomGrants(ctx)),
    ],
    authorizeMutation: async (ctx) => {
      await opponentSearchGuard(rooms)(ctx);
      await gameSessionSeatsGuard(rooms)(ctx);
    },
    register: registerMultiplayerNoticeActions,
    registerOutbox(registry) {
      registerMatchRoomConsumers(registry, rooms);
      registry.register(createMultiplayerNoticesConsumer(rules));
      registry.register(createMultiplayerTurnReminderConsumer(rules));
      registry.register(createMultiplayerAvailabilityConsumer(rules));
      registry.register(
        defineOutboxConsumer({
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
        })
      );
      registry.register(formOpponentMatchConsumer(rules, rooms));
      registry.register(retryOpponentMatchConsumer(rules, rooms));
      registry.register(settleMultiplayerDeadlineConsumer(rules, rooms));
    },
  });
}
