import type { RoomState } from '@platform/room-shared/types';
import type { GameCommandContext } from '@product/spaces-shared/game';
import {
  type GameSession,
  GameSessionsAttr,
  gameSessionPersonSide,
  gameSessionTerminal,
} from './game-session-state';
import type { Tournament, TournamentRequest } from './space-tournament';

export function shortRoster(entry: Tournament | undefined) {
  return (
    !!entry &&
    entry.first !== null &&
    entry.players.length - (entry.withdrawals?.length ?? 0) < entry.seats
  );
}

export function withinArena(entry: Tournament, now: number | undefined | null) {
  if (entry.format !== 'arena') return true;
  if (entry.endsAt === undefined || !entry.durationMinutes || now == null)
    return false;
  return (
    now >= entry.endsAt - entry.durationMinutes * 60_000 && now < entry.endsAt
  );
}

export function recordWithdrawal(
  state: RoomState,
  entry: Tournament,
  person: string,
  now: number
): Tournament | null {
  if (!playingMember(entry, person, now)) return null;
  const withdrawals = entry.withdrawals ?? [];
  const { history, current } = GameSessionsAttr.from(state);
  const first =
    history.length +
    Number(
      current !== null &&
        (entry.format !== 'swiss' || gameSessionTerminal(current))
    );
  return { ...entry, withdrawals: [...withdrawals, { person, first }] };
}

export function assignedToTournament(
  game: GameSession | null,
  entry: Tournament,
  person: string
) {
  return (
    !!game &&
    !gameSessionTerminal(game) &&
    ((game.tournamentPairing === entry.id &&
      !!game.tournamentSeats?.includes(person)) ||
      (game.tournamentId === entry.id &&
        gameSessionPersonSide(game, person) !== null))
  );
}

export function arenaPaused(entry: Tournament, person: string) {
  return (
    !!entry.pauses?.some(
      (pause) => pause.person === person && pause.limit === null
    ) && !entry.withdrawals?.some((w) => w.person === person)
  );
}

export function arenaExcluded(entry: Tournament, index: number) {
  const absent = new Set<string>();
  for (const w of entry.withdrawals ?? [])
    if (w.first <= index) absent.add(w.person);
  for (const pause of entry.pauses ?? [])
    if (pause.first <= index && (pause.limit === null || pause.limit > index))
      absent.add(pause.person);
  return [...absent];
}

function playingMember(entry: Tournament, person: string, at: number) {
  return (
    entry.first !== null &&
    entry.limit === null &&
    withinArena(entry, at) &&
    entry.players.includes(person) &&
    !entry.withdrawals?.some((w) => w.person === person)
  );
}

export function changeArenaPause(
  state: RoomState,
  entry: Tournament,
  ctx: Pick<GameCommandContext, 'identity' | 'ts'>,
  choice: Extract<TournamentRequest, { operation: 'pause' | 'resume' }>
): Tournament | null {
  const person = ctx.identity;
  if (
    entry.format !== 'arena' ||
    !playingMember(entry, person, ctx.ts) ||
    shortRoster(entry) ||
    choice.revision !== (entry.pauseRevision ?? 0)
  )
    return null;
  const { history, current } = GameSessionsAttr.from(state);
  if (assignedToTournament(current, entry, person)) return null;
  const pause = choice.operation === 'pause';
  if (arenaPaused(entry, person) === pause) return null;
  const next = history.length + Number(current !== null);
  const pauses = adjustPauses(entry, person, next, pause);
  if (!pauses) return null;
  return { ...entry, pauses, pauseRevision: choice.revision + 1 };
}

function adjustPauses(
  entry: Tournament,
  person: string,
  next: number,
  pause: boolean
) {
  const pauses = [...(entry.pauses ?? [])];
  if (pause) pauses.push({ person, first: next, limit: null });
  else {
    const index = pauses.findIndex(
      (p) => p.person === person && p.limit === null
    );
    const open = pauses[index];
    if (!open || next < open.first) return null;
    if (open.first === next) pauses.splice(index, 1);
    else pauses[index] = { ...open, limit: next };
  }
  return pauses;
}
