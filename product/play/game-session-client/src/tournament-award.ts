import { assert } from '@platform/assert-shared/singleton';
import type { RoomState } from '@platform/room-shared/types';
import { tournamentResults } from '@product/game-session-shared/competition-results';
import {
  type GameSession,
  GameSessionsAttr,
  gameSessionTerminal,
} from '@product/game-session-shared/game-session-state';
import { TournamentsAttr } from '@product/game-session-shared/space-tournament';

export type TournamentAward = {
  readonly points: number | null;
  readonly total: number;
  readonly rank: number;
};

export function inTournament(game: GameSession | null): boolean {
  return (
    game !== null &&
    gameSessionTerminal(game) &&
    (game.tournamentId ?? game.tournamentPairing) !== undefined
  );
}

export function tournamentAward(
  state: RoomState,
  game: GameSession | null,
  person: string,
  identify: (fen: string) => string | undefined
): TournamentAward | null {
  if (game === null || !inTournament(game)) return null;
  const id = game.tournamentId ?? game.tournamentPairing;
  const entry = TournamentsAttr.from(state).find((each) => each.id === id);
  if (entry === undefined || entry.first === null) return null;
  const { players } = tournamentResults(
    entry,
    GameSessionsAttr.from(state),
    identify
  );
  const player = players.find((each) => each.person === person);
  if (player === undefined) return null;
  const scored = player.results.find((result) => result.game.id === game.id);
  assert.ok(
    player.points >= (scored?.points ?? 0),
    'a tournament total includes every point it awarded'
  );
  return {
    points: scored?.points ?? null,
    total: player.points,
    rank: player.rank,
  };
}
