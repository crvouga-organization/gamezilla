import { assert } from '@platform/assert-shared/singleton';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import {
  DecideMultiplayerGame,
  encodePgnDelta,
  MATCH_NOT_IN_ROOM,
  MATCH_ROOM_BEHIND,
  type MatchDecision,
  multiplayerGameFromRoom,
} from './match-intent';
import {
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomTopic,
} from './match-room';
import { multiplayerPeople } from './multiplayer-roster';
import {
  SeatControlChanged,
  type SeatControlChangedPayload,
} from './simulation-execution';

function pgnMoveText(pgn: string): string {
  return pgn.startsWith('[')
    ? pgn.replace(/^(?:\[[^\n]*\]\r?\n)+\r?\n?/, '')
    : pgn;
}

export function pgnExtends(beforePgn: string, afterPgn: string): boolean {
  return (
    encodePgnDelta(pgnMoveText(beforePgn), pgnMoveText(afterPgn)).pgnMode !==
    'replace'
  );
}

export type MatchRooms = {
  readonly rooms: RoomServicePort;
  readonly games: Pick<MultiplayerGameRepository, 'byId'> &
    Partial<Pick<MultiplayerGameRepository, 'status'>>;
  readonly readSeatControls?: (
    ownerIds: readonly string[]
  ) => Promise<readonly SeatControlChangedPayload[]>;
};

type SentDecision = MatchDecision & {
  readonly actorId: string;
  readonly savedRevision?: number;
};

async function emptyMatchRoom(
  rooms: RoomServicePort,
  game: MultiplayerGame
): Promise<void> {
  assert.ok(
    game.outcome !== 'ongoing',
    'only the room of a match that is over is emptied'
  );
  await rooms.send(
    matchRoomTopic(game.id),
    `match:${game.id}:over`,
    MultiplayerGameChanged(game),
    { isLast: true }
  );
}

export async function emptyMatchRoomIfOver(
  { rooms, games }: MatchRooms,
  gameId: string
): Promise<boolean> {
  if (games.status !== undefined) {
    const status = await games.status(gameId);
    if (status === null || status.outcome === 'ongoing') return false;
  }
  const game = await games.byId(gameId);
  if (game === null || game.outcome === 'ongoing') return false;
  await emptyMatchRoom(rooms, game);
  return true;
}

async function sendMatchDecision(
  rooms: RoomServicePort,
  gameId: string,
  intent: SentDecision,
  requestId: string
): Promise<MultiplayerGame | null> {
  const receipt = await rooms.send(
    matchRoomTopic(gameId),
    `match-command:${JSON.stringify([intent.actorId, requestId])}`,
    DecideMultiplayerGame({ ...intent, gameId })
  );
  if (!receipt.ok) {
    const error = receipt.error;
    const code = 'code' in error ? error.code : undefined;
    if (code === MATCH_NOT_IN_ROOM) return null;
    throw new MutationError(
      code ?? 'GAME_COMMAND_REFUSED',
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

async function seedMatchRoom(
  rooms: RoomServicePort,
  game: MultiplayerGame,
  mayBegin: boolean
): Promise<boolean> {
  const seeded = await rooms.send(
    matchRoomTopic(game.id),
    `match:${game.id}:initial`,
    MultiplayerGameChanged(game),
    { mayBegin }
  );
  if (!seeded.ok) throw new Error('could not initialize the matched room');
  return matchRoomGame(seeded.state)?.id === game.id;
}

async function seedMissingMatchRoom(
  at: MatchRooms,
  gameId: string
): Promise<boolean> {
  const saved = await at.games.byId(gameId);
  if (saved?.outcome !== 'ongoing') return false;
  const isSeeded = await seedMatchRoom(at.rooms, saved, true);
  if (!isSeeded) return false;
  if (at.readSeatControls !== undefined) {
    const controls = await at.readSeatControls(multiplayerPeople(saved));
    await Promise.all(
      controls.map(async (control) => {
        const receipt = await at.rooms.send(
          matchRoomTopic(saved.id),
          `chess.seat-control:${JSON.stringify([control.ownerId, control.epoch])}`,
          SeatControlChanged(control),
          { mayBegin: false }
        );
        if (!receipt.ok)
          throw new Error('could not restore seat control for matched room');
      })
    );
  }
  return !(await emptyMatchRoomIfOver(at, gameId));
}

async function decideCaughtUp(
  rooms: RoomServicePort,
  game: MultiplayerGame,
  intent: SentDecision,
  requestId: string
): Promise<MultiplayerGame | null> {
  try {
    return await sendMatchDecision(rooms, game.id, intent, requestId);
  } catch (error) {
    if (!(error instanceof MutationError) || error.code !== MATCH_ROOM_BEHIND)
      throw error;
  }
  const told = await rooms.send(
    matchRoomTopic(game.id),
    `match:${game.id}:saved:${game.revision}`,
    MultiplayerGameChanged(game),
    { mayBegin: false }
  );
  if (!told.ok) throw new Error('could not bring the matched room up to date');
  return sendMatchDecision(rooms, game.id, intent, `${requestId}:caught-up`);
}

export async function runLiveMatchCommand(
  at: MatchRooms,
  game: MultiplayerGame,
  intent: MatchDecision & { readonly actorId: string },
  requestId: string
): Promise<MultiplayerGame | null> {
  const asked = { ...intent, savedRevision: game.revision };
  const decided = await decideCaughtUp(at.rooms, game, asked, requestId);
  if (decided !== null) return decided;
  return (await seedMissingMatchRoom(at, game.id))
    ? sendMatchDecision(at.rooms, game.id, asked, requestId)
    : null;
}

export async function replayEndedLiveMatchCommand(
  { rooms }: Pick<MatchRooms, 'rooms'>,
  game: MultiplayerGame,
  intent: MatchDecision & { readonly actorId: string },
  requestId: string
): Promise<MultiplayerGame | null> {
  const current = matchRoomGame(await rooms.read(matchRoomTopic(game.id)));
  if (current?.id !== game.id) return null;
  if (current.outcome === game.outcome && current.reason === game.reason)
    return sendMatchDecision(rooms, game.id, intent, requestId);
  await emptyMatchRoom(rooms, game);
  return null;
}
