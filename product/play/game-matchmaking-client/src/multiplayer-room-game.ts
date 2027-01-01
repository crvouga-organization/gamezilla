import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type { MatchRoomGame } from '@product/game-matchmaking-shared/match-room';
import { readinessWithdrawn } from '@product/game-matchmaking-shared/match-room-guards';

type SavedKey =
  | 'outcome'
  | 'setup_ready'
  | 'paused_at_ms'
  | 'clock_at_ms'
  | 'white_ms'
  | 'black_ms'
  | 'red_ms'
  | 'blue_ms'
  | 'draw_offer_by'
  | 'rematch_offer_by'
  | 'draw_votes'
  | 'rematch_votes';

type SavedGame = Pick<MultiplayerGame, 'id' | 'revision'> & {
  readonly [K in SavedKey]?: MultiplayerGame[K] | undefined;
};

function staleTiming(current: SavedGame, room: MatchRoomGame): boolean {
  if (room.revision !== current.revision || room.outcome !== 'ongoing')
    return false;
  if (
    current.paused_at_ms !== undefined &&
    room.paused_at_ms !== current.paused_at_ms
  )
    return true;
  if (current.clock_at_ms == null || room.clock_at_ms === undefined)
    return false;
  if (room.clock_at_ms !== current.clock_at_ms)
    return room.clock_at_ms === null || room.clock_at_ms < current.clock_at_ms;
  return (['white_ms', 'black_ms', 'red_ms', 'blue_ms'] as const).some(
    (key) =>
      current[key] !== undefined &&
      room[key] !== undefined &&
      current[key] !== room[key]
  );
}

function keepRoomDrawState(current: SavedGame, room: MatchRoomGame): boolean {
  return (
    current.outcome === 'ongoing' &&
    room.outcome === 'ongoing' &&
    (room.draw_revision ?? 0) > 0
  );
}

function withSavedOffers(
  current: SavedGame,
  room: MatchRoomGame
): MatchRoomGame {
  if (room.revision !== current.revision || room.outcome !== current.outcome)
    return room;
  if (keepRoomDrawState(current, room)) return room;
  const fields =
    room.outcome === 'ongoing'
      ? (['draw_offer_by', 'draw_votes'] as const)
      : (['rematch_offer_by', 'rematch_votes'] as const);
  let result = room;
  for (const key of fields) {
    if (current[key] !== undefined && current[key] !== room[key])
      result = { ...result, [key]: current[key] };
  }
  return result;
}

function sameOutcome(current: SavedGame, room: MatchRoomGame): boolean {
  return (
    current.outcome === undefined ||
    current.outcome === 'ongoing' ||
    current.outcome === room.outcome
  );
}

function keepsSetup(current: SavedGame, room: MatchRoomGame): boolean {
  return room.setup_ready === undefined || !readinessWithdrawn(current, room);
}

export function matchingMultiplayerRoomGame(
  current: SavedGame | null,
  room: MatchRoomGame | null
): MatchRoomGame | null {
  if (!current || !room || room.id !== current.id) return null;
  if (staleTiming(current, room)) return null;
  return sameOutcome(current, room) &&
    keepsSetup(current, room) &&
    room.revision >= current.revision
    ? withSavedOffers(current, room)
    : null;
}

export function matchRoomToOpen(
  row: Pick<MultiplayerGame, 'id' | 'outcome'> | null
): string | undefined {
  return row?.outcome === 'ongoing' ? row.id : undefined;
}

export function lastShownInRoom(
  shown: MatchRoomGame | null,
  before: MatchRoomGame | null,
  matchId: string | undefined
): MatchRoomGame | null {
  return shown ?? (before?.id === matchId ? before : null);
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

function settledRoomRow(
  row: MultiplayerGame,
  candidate: MatchRoomGame | null
): MultiplayerGame {
  if (
    row.pgn === '' &&
    candidate !== null &&
    candidate.id === row.id &&
    candidate.pgn !== ''
  ) {
    return { ...row, pgn: candidate.pgn };
  }
  return row;
}

export function withRoom(
  row: MultiplayerGame,
  candidate: MatchRoomGame | null
): MultiplayerGame {
  if (row.outcome !== 'ongoing') return settledRoomRow(row, candidate);
  const room = matchingMultiplayerRoomGame(row, candidate);
  if (room === null) return row;
  const defined = Object.fromEntries(
    Object.entries(room).filter(([, value]) => value !== undefined)
  );
  if (room.revision === row.revision && room.outcome === row.outcome) {
    delete defined['paused_at_ms'];
    if (row.clock_at_ms !== null) delete defined['clock_at_ms'];
    if (!keepRoomDrawState(row, room)) {
      delete defined['draw_offer_by'];
      delete defined['draw_votes'];
    }
    delete defined['rematch_offer_by'];
    delete defined['rematch_votes'];
    delete defined['stand_ins'];
    delete defined['turn_due_ms'];
    delete defined['turn_due_revision'];
  }
  return { ...row, ...defined };
}
