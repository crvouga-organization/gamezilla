import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import {
  type GameSession,
  GameSessionsAttr,
  gameSessionTerminal,
} from './game-session-state';
import type { Tournament } from './space-tournament';

export function withinArena(entry: Tournament, now: number | undefined | null) {
  if (entry.format !== 'arena') return true;
  if (entry.endsAt === undefined || !entry.durationMinutes || now == null)
    return false;
  return (
    now >= entry.endsAt - entry.durationMinutes * 60_000 && now < entry.endsAt
  );
}

export function withdrawArena(
  state: RoomState,
  entry: Tournament,
  person: string,
  now: number
): Tournament | null {
  if (
    entry.first === null ||
    entry.limit !== null ||
    !entry.players.includes(person)
  )
    return null;
  if (entry.format !== 'arena' || !withinArena(entry, now)) return null;
  const withdrawals = entry.withdrawals ?? [];
  if (withdrawals.some((w) => w.person === person)) return null;
  const { history, current } = GameSessionsAttr.from(state);
  const first = history.length + Number(current !== null);
  return { ...entry, withdrawals: [...withdrawals, { person, first }] };
}

export function assignedToArena(
  game: GameSession | null,
  entry: Tournament,
  person: string
) {
  return (
    !!game &&
    !gameSessionTerminal(game) &&
    game.tournamentPairing === entry.id &&
    !!game.tournamentSeats?.includes(person)
  );
}
