import { DecideMultiplayerGame } from '@libs/game-matchmaking-shared-ts/match-intent';
import {
  MATCH_ROOM_MODULE,
  SubmitMatchMove,
} from '@libs/game-matchmaking-shared-ts/match-room';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { GameDefinition } from '@libs/spaces-shared-ts/game';
import type { Message } from '@pkgs/message-shared-ts/message';
import { ROOM_SERVICE_GRANT } from '@pkgs/room-root-shared-ts/service-identity';
import { SubmitMatchSimulationInput } from './simulation-match-input';
import {
  CheckpointLocalSimulation,
  CheckpointSimulation,
} from './simulation-session-state';

function participantPermission(
  message: Message,
  matched: boolean
): ReturnType<NonNullable<GameDefinition['permissionForCommand']>> {
  if (SubmitMatchMove.is(message))
    return {
      key: PERMISSION.gameMultiplayerPlay,
      reason: 'only participants may play',
    };
  if (isSimulationInput(message))
    return {
      key: matched
        ? PERMISSION.gameMultiplayerPlay
        : PERMISSION.gameSessionPlay,
      reason: 'only participants may play',
    };
  if (RequestSimulationSnapshot.is(message))
    return {
      key: matched
        ? PERMISSION.gameMultiplayerWatch
        : PERMISSION.gameSessionWatch,
      reason: 'join the space to watch',
    };
  return null;
}

export function simulationCommandPermission(
  message: Message,
  topic: string
): ReturnType<NonNullable<GameDefinition['permissionForCommand']>> {
  if (CheckpointSimulation.is(message) || DecideMultiplayerGame.is(message))
    return {
      key: ROOM_SERVICE_GRANT,
      reason: 'only the game authority records live state',
    };
  if (CheckpointLocalSimulation.is(message)) return null;
  const matched = topic.startsWith(`${MATCH_ROOM_MODULE}:`);
  if (SimulationStateChanged.is(message))
    return matched
      ? {
          key: ROOM_SERVICE_GRANT,
          reason: 'only the game authority shares a matched game',
        }
      : null;
  return participantPermission(message, matched);
}

function isSimulationInput(message: Message): boolean {
  return (
    SubmitSimulationInput.is(message) || SubmitMatchSimulationInput.is(message)
  );
}
