import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import { withdrawArena } from './arena-membership';
import type { GameSessionOperation } from './game-session-choice';
import type { GameSession } from './game-session-state';
import { TournamentChanged, TournamentsAttr } from './space-tournament';

function resigningArena(state: RoomState, game: GameSession | null) {
  if (
    game?.status !== 'active' ||
    game.sides.length < 3 ||
    !game.tournamentId ||
    game.tournamentPairing !== game.tournamentId
  )
    return undefined;
  return TournamentsAttr.from(state).find(
    (e) =>
      e.id === game.tournamentId && e.format === 'arena' && e.limit === null
  );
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
  const update = entry && withdrawArena(state, entry, ctx.identity, ctx.ts);
  return update
    ? { ...result, events: [...result.events, TournamentChanged(update)] }
    : result;
}
