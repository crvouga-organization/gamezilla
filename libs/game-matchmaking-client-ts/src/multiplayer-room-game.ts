import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  type MatchRoomGame,
  readinessWithdrawn,
} from '@libs/game-matchmaking-shared-ts/match-room';

export function matchingMultiplayerRoomGame(
  current: Pick<
    MatchRoomGame,
    'id' | 'revision' | 'outcome' | 'setup_ready'
  > | null,
  room: MatchRoomGame | null
): MatchRoomGame | null {
  return current !== null &&
    room !== null &&
    room.id === current.id &&
    (current.outcome === 'ongoing' || room.outcome === current.outcome) &&
    (room.setup_ready === undefined || !readinessWithdrawn(current, room)) &&
    room.revision >= current.revision
    ? room
    : null;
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
