import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from './game-state';
import {
  endMultiplayerGame,
  matchPhase,
  otherPerson,
  requireUnfinished,
} from './game-state';
import {
  DRAWN_BY_ABSENCE,
  type MatchConnection,
  type MatchPresence,
  STAYED_AWAY,
} from './match-presence';
import { multiplayerSideOf, multiplayerSides } from './multiplayer-roster';
import { isDailyTimeControl } from './time-control';

export const MATCH_AWAY_CLAIM_MS = 60_000;

export const MATCH_AWAY_ALLOWANCE_MS = 120_000;

export const MATCH_AWAY_LEAST_MS = 15_000;

function awayGraceMs(connection: MatchConnection | undefined): number {
  const left = MATCH_AWAY_ALLOWANCE_MS - (connection?.waitedMs ?? 0);
  return Math.min(MATCH_AWAY_CLAIM_MS, Math.max(MATCH_AWAY_LEAST_MS, left));
}

function heldUpByAbsence(game: MultiplayerGame): boolean {
  return (
    multiplayerSides(game).length === 2 &&
    game.turn !== '' &&
    matchPhase(game) === 'playing' &&
    !isDailyTimeControl(game.time_control)
  );
}

export function opponentAwaySince(
  game: MultiplayerGame,
  person: string,
  presence: MatchPresence
): number | null {
  if (!heldUpByAbsence(game) || multiplayerSideOf(game, person) === null)
    return null;
  const opponent = presence[otherPerson(game, person)];
  const own = presence[person];
  return opponent === undefined || opponent.here || own?.here !== true
    ? null
    : opponent.since;
}

export function awayClaimAtMs(
  game: MultiplayerGame,
  person: string,
  presence: MatchPresence
): number | null {
  const since = opponentAwaySince(game, person, presence);
  if (since === null) return null;
  const opponentMoved = game.turn === person ? (game.clock_at_ms ?? 0) : 0;
  return (
    Math.max(since, presence[person]?.since ?? since, opponentMoved) +
    awayGraceMs(presence[otherPerson(game, person)])
  );
}

export function canWinByClaim(
  game: MultiplayerGame,
  person: string,
  rules: TurnGames
): boolean {
  const side = multiplayerSideOf(game, person);
  return (
    side !== null &&
    rules.turnsForPosition(game.fen)?.canWin(game.fen, side) === true
  );
}

type Claiming = { readonly presence: MatchPresence; readonly nowMs: number };

function requireClaim(
  game: MultiplayerGame,
  person: string,
  at: Claiming
): void {
  requireUnfinished(game);
  const claimAt = awayClaimAtMs(game, person, at.presence);
  if (claimAt === null || at.nowMs < claimAt)
    throw new MutationError(
      'CHESS_OPPONENT_MAY_RETURN',
      'Your opponent may still return.'
    );
}

export function claimDraw(
  game: MultiplayerGame,
  person: string,
  at: Claiming
): MultiplayerGame {
  requireClaim(game, person, at);
  return endMultiplayerGame(game, 'draw', DRAWN_BY_ABSENCE);
}

export function claimWin(
  game: MultiplayerGame,
  person: string,
  at: Claiming & { readonly rules: TurnGames }
): MultiplayerGame {
  requireClaim(game, person, at);
  const side = multiplayerSideOf(game, person);
  if (side === null || !canWinByClaim(game, person, at.rules))
    return endMultiplayerGame(game, 'draw', DRAWN_BY_ABSENCE);
  return endMultiplayerGame(game, side, STAYED_AWAY);
}
