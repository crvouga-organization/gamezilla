import { present } from '@platform/assert-shared/present';
import { createDurableObjectAdapter } from '@platform/room-adapter-durable-object-server/adapter';
import type { RoomServiceReadyContext } from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import type {
  DurableObjectInstance,
  DurableObjectInstanceState,
  DurableObjectTelemetry,
  RoomUsageSink,
  RoomUsageSummary,
} from '@platform/room-adapter-durable-object-shared/types';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import {
  createTurnGames,
  prepareTurnGames,
} from '@platform/turn-game-shared/game-rules';
import {
  GAME_DEFINITIONS,
  PLAYABLE_GAME_DEFINITIONS,
} from '@product/game-plugins-shared/game-plugins';
import { createRoomService } from '@product/room-app-shared/create-room-service';
import type { RoomServerEnv } from '@product/room-app-shared/room-server-env';
import { composeRoomModules } from '@product/spaces-shared/load-game-plugins';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import { SPACE_ROOM_MODULE_NAME } from '@product/spaces-shared/space-room-topic';
import {
  ApplySpaceMembership,
  ApplySpaceRestrictions,
  ObserveSpacePresence,
} from '@product/spaces-shared/space-service-command';
import {
  handleMatchGrantUpgrade,
  type MatchGrantWorkerEnv,
} from './match-grant-upgrade';
import { withReactionStorage } from './match-reaction-storage';
import {
  type RoomAuthorityHubNamespace,
  reportRoomAuthority,
} from './room-authority-hub';

export type { RoomUsageSink, RoomUsageSummary };

const TURN_GAMES = createTurnGames(
  PLAYABLE_GAME_DEFINITIONS.map((game) => game.registration)
);

const SERVICE_COMMANDS_WITHOUT_TURN_RULES: ReadonlySet<string> = new Set([
  ApplySpaceMembership.type,
  ApplySpaceRestrictions.type,
  ObserveSpacePresence.type,
]);

export function needsTurnGameRulesForService(
  context: Omit<RoomServiceReadyContext, 'moduleName'> & {
    readonly moduleName: string;
  }
): boolean {
  if (context.operation !== 'send') return false;
  if (context.moduleName !== SPACE_ROOM_MODULE_NAME) return false;
  return (
    context.commandType === undefined ||
    !SERVICE_COMMANDS_WITHOUT_TURN_RULES.has(context.commandType)
  );
}

export function createRoomServerDurableObject<
  WorkerEnv extends MatchGrantWorkerEnv & {
    readonly ROOM?: Parameters<typeof createRoomService>[0];
    readonly PUBSUB_HUB?: RoomAuthorityHubNamespace;
  },
>(
  env: RoomServerEnv,
  telemetry: (workerEnv: WorkerEnv) => DurableObjectTelemetry,
  onUsageSummary?: RoomUsageSink | undefined
) {
  const options = {
    modules: composeRoomModules(
      GAME_DEFINITIONS,
      () => env.clock.now(),
      env.random
    ),
    authorize: createSpaceRoomAuthorizer(GAME_DEFINITIONS),
    readRoom: (workerEnv: WorkerEnv, topic: string) =>
      createRoomService(workerEnv.ROOM).read(topic),
    ready: () => prepareTurnGames(TURN_GAMES),
    readyForService: needsTurnGameRulesForService,
    onBeforeUpgrade: handleMatchGrantUpgrade,
    clock: env.clock,
    timers: env.timers,
    createId: env.createId,
    telemetry,
    serviceIdentity: ROOM_SERVICE_IDENTITY,
    onAuthorityChange: (workerEnv: WorkerEnv, topic: string, online: boolean) =>
      reportRoomAuthority(workerEnv.PUBSUB_HUB, topic, online),
    ...(onUsageSummary === undefined ? {} : { onUsageSummary }),
  };
  return class RoomServer implements DurableObjectInstance {
    private readonly room: DurableObjectInstance;

    constructor(ctx: DurableObjectInstanceState, worker: WorkerEnv) {
      const storage = present(ctx.storage, 'room storage for reaction limits');
      const Adapter = createDurableObjectAdapter({
        ...options,
        modules: options.modules.map((module) =>
          withReactionStorage(module, storage)
        ),
      });
      this.room = new Adapter(ctx, worker);
    }

    fetch(request: Request) {
      return this.room.fetch(request);
    }
    alarm() {
      return this.room.alarm?.();
    }
    webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
      return this.room.webSocketMessage?.(ws, message);
    }
    webSocketClose(ws: WebSocket, code: number, reason: string) {
      return this.room.webSocketClose?.(ws, code, reason);
    }
    webSocketError(ws: WebSocket, error: unknown) {
      return this.room.webSocketError?.(ws, error);
    }
  };
}
