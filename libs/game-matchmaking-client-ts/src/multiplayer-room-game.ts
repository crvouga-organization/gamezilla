import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import type { MatchRoomGame } from '@libs/game-matchmaking-shared-ts/match-room';

type StoredMatch = Pick<MultiplayerGame, 'id' | 'revision'> &
  Partial<Pick<MultiplayerGame, 'outcome'>>;

function preferStoredCheckpoint(current: StoredMatch, room: MatchRoomGame) {
  return (
    (room.execution === undefined || current.outcome !== 'ongoing') &&
    room.revision === current.revision &&
    room.outcome === current.outcome
  );
}

export function matchingMultiplayerRoomGame(
  current: StoredMatch | null,
  room: MatchRoomGame | null
): MatchRoomGame | null {
  if (!current || !room || room.id !== current.id) return null;
  if (room.revision < current.revision) return null;
  if (
    current.outcome &&
    current.outcome !== 'ongoing' &&
    current.outcome !== room.outcome
  )
    return null;
  return preferStoredCheckpoint(current, room) ? null : room;
}

export function awaitsMatchRoom(
  row: Pick<MultiplayerGame, 'outcome' | 'fen'> | null,
  opening: boolean,
  rules: {
    readonly forPosition: (fen: string) => { readonly id: string };
    readonly simulation: (id: string) => unknown;
  }
): boolean {
  return (
    row !== null &&
    opening &&
    row.outcome === 'ongoing' &&
    rules.simulation(rules.forPosition(row.fen).id) !== undefined
  );
}
