import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { MultiplayerGame } from './game-state';
import {
  DecideMultiplayerGame,
  type MatchDecision,
  multiplayerGameFromRoom,
} from './match-intent';
import {
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomTopic,
} from './match-room';

async function sendMatchDecision(
  rooms: RoomServicePort,
  gameId: string,
  intent: MatchDecision & { readonly actorId: string },
  requestId: string
): Promise<MultiplayerGame> {
  const receipt = await rooms.send(
    matchRoomTopic(gameId),
    `match-command:${JSON.stringify([intent.actorId, requestId])}`,
    DecideMultiplayerGame({ ...intent, gameId })
  );
  if (!receipt.ok) {
    const error = receipt.error;
    throw new MutationError(
      'code' in error
        ? (error.code ?? 'GAME_COMMAND_REFUSED')
        : 'GAME_COMMAND_REFUSED',
      'reason' in error
        ? (error.reason ?? 'This game is unavailable. Try again.')
        : 'This game is unavailable. Try again.'
    );
  }
  const accepted = matchRoomGame(receipt.state);
  if (accepted === null || accepted.id !== gameId)
    throw new Error('missing authoritative match receipt');
  return multiplayerGameFromRoom(accepted);
}

async function seedMatchRoom(rooms: RoomServicePort, game: MultiplayerGame) {
  const seeded = await rooms.send(
    matchRoomTopic(game.id),
    `match:${game.id}:initial`,
    MultiplayerGameChanged(game)
  );
  if (!seeded.ok) throw new Error('could not initialize the matched room');
  return seeded.state;
}

export async function runLiveMatchCommand(
  rooms: RoomServicePort,
  game: MultiplayerGame,
  intent: MatchDecision & { readonly actorId: string },
  requestId: string
): Promise<MultiplayerGame> {
  await seedMatchRoom(rooms, game);
  return sendMatchDecision(rooms, game.id, intent, requestId);
}

export async function tryRunLiveMatchCommand(
  rooms: RoomServicePort,
  game: MultiplayerGame,
  intent: MatchDecision & { readonly actorId: string },
  requestId: string
): Promise<MultiplayerGame | null> {
  const current = matchRoomGame(await seedMatchRoom(rooms, game));
  if (current === null || current.id !== game.id) return null;
  return sendMatchDecision(rooms, game.id, intent, requestId);
}

export async function tryReplayEndedLiveMatchCommand(
  rooms: RoomServicePort,
  game: MultiplayerGame,
  intent: MatchDecision & { readonly actorId: string },
  requestId: string
): Promise<MultiplayerGame | null> {
  const current = matchRoomGame(await rooms.read(matchRoomTopic(game.id)));
  if (
    current === null ||
    current.id !== game.id ||
    current.outcome === 'ongoing'
  )
    return null;
  return sendMatchDecision(rooms, game.id, intent, requestId);
}
