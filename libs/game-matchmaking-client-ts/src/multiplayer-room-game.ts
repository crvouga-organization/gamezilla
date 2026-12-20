import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  type MatchRoomGame,
  readinessWithdrawn,
} from '@libs/game-matchmaking-shared-ts/match-room';

export function matchingMultiplayerRoomGame(
  current:
    | (Pick<MatchRoomGame, 'id' | 'revision' | 'setup_ready'> &
        Partial<Pick<MatchRoomGame, 'outcome'>>)
    | null,
  room: MatchRoomGame | null
): MatchRoomGame | null {
  return current !== null &&
    room !== null &&
    room.id === current.id &&
    (current.outcome === undefined ||
      current.outcome === 'ongoing' ||
      current.outcome === room.outcome) &&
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

export function withRoom(
  row: MultiplayerGame,
  candidate: MatchRoomGame | null
): MultiplayerGame {
  const room = matchingMultiplayerRoomGame(row, candidate);
  if (row.outcome !== 'ongoing' && room?.outcome === 'ongoing') return row;
  if (room === null) return row;
  const defined = Object.fromEntries(
    Object.entries(room).filter(([, value]) => value !== undefined)
  );
  if (room.revision === row.revision && room.outcome === row.outcome) {
    delete defined['paused_at_ms'];
    if (row.clock_at_ms !== null) delete defined['clock_at_ms'];
    delete defined['draw_offer_by'];
    delete defined['draw_votes'];
    delete defined['rematch_offer_by'];
    delete defined['rematch_votes'];
  }
  return { ...row, ...defined };
}
