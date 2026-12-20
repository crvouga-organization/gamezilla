import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import type { GameSession } from './game-session-state';
import { TournamentsAttr } from './space-tournament';

export function expiredArenaPairingAt(
  state: RoomState,
  game: GameSession | null
) {
  if (game?.status !== 'configuring' || !game.tournamentPairing) return;
  return TournamentsAttr.from(state).find(
    (entry) =>
      entry.id === game.tournamentPairing &&
      entry.format === 'arena' &&
      entry.limit === null
  )?.endsAt;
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
