import type { HandleResult, RoomState } from '@platform/room-shared/types';
import type { GameCommandContext } from '@product/spaces-shared/game';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { recordWithdrawal } from './arena-membership';
import type { GameSessionOperation } from './game-session-choice';
import type { GameSession } from './game-session-state';
import { TournamentChanged, TournamentsAttr } from './space-tournament';

function pairedArena(state: RoomState, game: GameSession) {
  if (!game.tournamentPairing) return undefined;
  return TournamentsAttr.from(state).find(
    (entry) =>
      entry.id === game.tournamentPairing &&
      entry.format === 'arena' &&
      entry.limit === null
  );
}

export function expiredArenaPairingAt(
  state: RoomState,
  game: GameSession | null
) {
  if (game?.status === 'configuring') return pairedArena(state, game)?.endsAt;
  return undefined;
}

export function canCancelExpiredArena(
  game: GameSession,
  actor: string,
  room?: { readonly state?: RoomState; readonly now: number }
) {
  if (!room?.state) return false;
  const end = expiredArenaPairingAt(room.state, game);
  return (
    end !== undefined &&
    room.now >= end &&
    SpaceMembersRoomAttr.hostMemberId.from(room.state) === actor
  );
}

function resigningArena(state: RoomState, game: GameSession | null) {
  if (
    game?.status !== 'active' ||
    game.sides.length < 3 ||
    game.tournamentPairing !== game.tournamentId
  )
    return undefined;
  return pairedArena(state, game);
}

export function isArenaResignation(state: RoomState, game: GameSession | null) {
  return !!resigningArena(state, game);
}

export function withArenaResignation(
  decision: { state: RoomState; ctx: GameCommandContext; game: GameSession },
  operation: GameSessionOperation,
  completed: GameSession,
  result: HandleResult
): HandleResult {
  if (
    operation !== 'resign' ||
    !result.ok ||
    completed.outcomeReason !== 'participant withdrew'
  )
    return result;
  const { state, ctx, game } = decision;
  const entry = resigningArena(state, game);
  const update = entry && recordWithdrawal(state, entry, ctx.identity, ctx.ts);
  return update
    ? { ...result, events: [...result.events, TournamentChanged(update)] }
    : result;
}
