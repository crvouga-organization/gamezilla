import { createDurableObjectAdapter } from '@platform/room-adapter-durable-object-server/adapter';
import type { RoomServiceReadyContext } from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import type { DurableObjectTelemetry } from '@platform/room-adapter-durable-object-shared/types';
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
  type RoomAuthorityHubNamespace,
  reportRoomAuthority,
} from './room-authority-hub';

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
  WorkerEnv extends {
    readonly ROOM?: Parameters<typeof createRoomService>[0];
    readonly PUBSUB_HUB?: RoomAuthorityHubNamespace;
  },
>(
  env: RoomServerEnv,
  telemetry: (workerEnv: WorkerEnv) => DurableObjectTelemetry
) {
  return createDurableObjectAdapter({
    modules: composeRoomModules(
      GAME_DEFINITIONS,
      () => env.clock.now(),
      env.random
    ),
    authorize: createSpaceRoomAuthorizer(GAME_DEFINITIONS),
    readRoom: (workerEnv: WorkerEnv, topic) =>
      createRoomService(workerEnv.ROOM).read(topic),
    ready: () => prepareTurnGames(TURN_GAMES),
    readyForService: needsTurnGameRulesForService,
    clock: env.clock,
    timers: env.timers,
    createId: env.createId,
    telemetry,
    serviceIdentity: ROOM_SERVICE_IDENTITY,
    onAuthorityChange: (workerEnv, topic, online) =>
      reportRoomAuthority(workerEnv.PUBSUB_HUB, topic, online),
  });
}
