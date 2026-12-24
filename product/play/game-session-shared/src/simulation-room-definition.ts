import { createMessageRouter } from '@platform/message-shared/router';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type {
  GameCommandContext,
  GameDefinition,
} from '@product/spaces-shared/game';
import { GameSessionsAttr } from './game-session-state';
import { simulationCommandPermission } from './simulation-command-permission';
import { checkpointLocalSimulation } from './simulation-local-checkpoint';
import {
  checkpointRoomSimulation,
  expireRoomSimulation,
  simulationCustomEffects,
} from './simulation-room-checkpoint';
import { createRoomSimulationRuntime } from './simulation-room-runtime';
import {
  CheckpointLocalSimulation,
  CheckpointSimulation,
  ExpireSimulation,
  simulationSessionCmdNs,
} from './simulation-session-state';

export function withSimulationGameSessions(
  game: GameDefinition,
  rules: TurnGames
): GameDefinition {
  const withPermissions: GameDefinition = {
    ...game,
    permissionForCommand: (message, topic) =>
      simulationCommandPermission(message, topic) ??
      game.permissionForCommand?.(message, topic) ??
      null,
  };
  if (!rules.games.some((entry) => entry.simulation !== undefined))
    return withPermissions;
  const router = createMessageRouter<
    RoomState,
    GameCommandContext,
    HandleResult
  >(simulationSessionCmdNs)
    .on(CheckpointLocalSimulation, (state, ctx, message) =>
      checkpointLocalSimulation(state, ctx, message.payload, rules)
    )
    .on(CheckpointSimulation, (state, ctx, message) =>
      checkpointRoomSimulation(state, ctx, message.payload, rules)
    )
    .on(ExpireSimulation, (state, ctx, message) =>
      expireRoomSimulation(state, ctx, message.payload, rules)
    );
  return {
    ...withPermissions,
    commandRouters: [
      ...game.commandRouters,
      { namespace: simulationSessionCmdNs, router },
    ],
    recoverEffects: (state) => [
      ...game.recoverEffects(state),
      ...simulationCustomEffects(GameSessionsAttr.from(state).current),
    ],
    createRuntime: (ports) => createRoomSimulationRuntime(ports, rules),
  };
}
