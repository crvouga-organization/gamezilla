import type { Message } from '@platform/message-shared/message';
import { ROOM_SERVICE_GRANT } from '@platform/room-shared/service-identity';
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import {
  MATCH_ROOM_MODULE,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { SubmitMatchDecision } from '@product/game-matchmaking-shared/simulation-execution';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { GameDefinition } from '@product/spaces-shared/game';
import {
  ReactToMatch,
  SubmitMatchSimulationInput,
} from './simulation-match-input';
import {
  CheckpointLocalSimulation,
  CheckpointSimulation,
} from './simulation-session-state';

function participantPermission(
  message: Message,
  matched: boolean
): ReturnType<NonNullable<GameDefinition['permissionForCommand']>> {
  if (
    SubmitMatchMove.is(message) ||
    (matched && message.type === ReactToMatch.type)
  )
    return {
      key: PERMISSION.gameMultiplayerPlay,
      reason: 'only participants may play',
    };
  if (SubmitMatchDecision.is(message))
    return message.payload.kind === 'resign'
      ? {
          key: PERMISSION.gameMultiplayerResign,
          reason: 'only participants may resign',
        }
      : {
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
