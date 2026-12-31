import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from './game-state';
import {
  bothHaveMoved,
  endMultiplayerGame,
  matchActions,
  otherPerson,
  requireUnfinished,
} from './game-state';
import {
  awayClaimAtMs,
  DRAWN_BY_ABSENCE,
  type MatchPresence,
  STAYED_AWAY,
} from './match-presence';
import { stayedPeople } from './match-turn-limit';
import {
  multiplayerPeople,
  multiplayerSideOf,
  multiplayerSides,
  multiplayerVotes,
} from './multiplayer-roster';

const RESIGNATION = 'resignation';
const ABORT = 'abort';
const AGREEMENT = 'agreement';

function wonWithout(game: MultiplayerGame, actorId: string): 'white' | 'black' {
  return game.white_id === actorId ? 'black' : 'white';
}

export function resignGame(
  game: MultiplayerGame,
  actorId: string,
  started = bothHaveMoved(game)
): MultiplayerGame {
  const winner = wonWithout(game, actorId);
  if (game.reason === RESIGNATION && game.outcome === winner) return game;
  requireUnfinished(game);
  if (matchActions(game, started).leave !== 'resign')
    throw new MutationError(
      'CHESS_ABORT_INSTEAD',
      'Abort the multiplayer game instead: resigning waits until play begins.'
    );
  if (multiplayerSides(game).length > 2)
    return endMultiplayerGame(game, 'draw', 'participant withdrew');
  return endMultiplayerGame(game, winner, RESIGNATION);
}

export function withdrawFromGame(
  game: MultiplayerGame,
  actorId: string,
  started = bothHaveMoved(game)
): MultiplayerGame {
  if (game.outcome !== 'ongoing') return game;
  if (multiplayerSides(game).length > 2)
    return endMultiplayerGame(game, 'draw', 'participant withdrew');
  if (!started) return endMultiplayerGame(game, 'aborted', 'account deletion');
  return endMultiplayerGame(
    game,
    wonWithout(game, actorId),
    'account deletion'
  );
}

export function abortGame(
  game: MultiplayerGame,
  started = bothHaveMoved(game)
): MultiplayerGame {
  requireUnfinished(game);
  if (matchActions(game, started).leave !== 'abort')
    throw new MutationError(
      'CHESS_ABORT_TOO_LATE',
      'The multiplayer game can no longer be aborted.'
    );
  return endMultiplayerGame(game, 'aborted', ABORT);
}

function drawByAgreement(game: MultiplayerGame): MultiplayerGame {
  return endMultiplayerGame(game, 'draw', AGREEMENT);
}

type Ending = Pick<MultiplayerGame, 'outcome' | 'reason'>;

const ABSENCE_DRAW: Ending = { outcome: 'draw', reason: DRAWN_BY_ABSENCE };

function askedFor(
  kind: string,
  game: MultiplayerGame,
  actorId: string
): readonly Ending[] {
  switch (kind) {
    case 'abort':
      return [{ outcome: 'aborted', reason: ABORT }];
    case 'offer-draw':
    case 'accept-draw':
      return [{ outcome: 'draw', reason: AGREEMENT }];
    case 'claim-draw':
      return multiplayerSideOf(game, actorId) === null ? [] : [ABSENCE_DRAW];
    case 'claim-win': {
      const side = multiplayerSideOf(game, actorId);
      return side === null
        ? []
        : [{ outcome: side, reason: STAYED_AWAY }, ABSENCE_DRAW];
    }
    default:
      return [];
  }
}

export function hasComeTrue(
  kind: string,
  game: MultiplayerGame,
  actorId: string
): boolean {
  return askedFor(kind, game, actorId).some(
    (asked) => game.outcome === asked.outcome && game.reason === asked.reason
  );
}

export function offerDraw(
  game: MultiplayerGame,
  actorId: string
): MultiplayerGame {
  requireUnfinished(game);
  if (multiplayerSides(game).length > 2) {
    const offer = game.draw_offer_by;
    const votes = offer ? multiplayerVotes(game, game.draw_votes) : [];
    return consentToDraw(
      { ...game, draw_offer_by: offer || actorId },
      actorId,
      votes
    );
  }
  if (game.draw_offer_by === otherPerson(game, actorId))
    return drawByAgreement(game);
  return { ...game, draw_offer_by: actorId };
}

function consentToDraw(
  game: MultiplayerGame,
  actorId: string,
  prior: readonly string[]
): MultiplayerGame {
  const votes = [...new Set([...prior, actorId])];
  return stayedPeople(game).every((person) => votes.includes(person))
    ? drawByAgreement(game)
    : { ...game, draw_votes: JSON.stringify(votes) };
}

function requireOfferedDraw(game: MultiplayerGame, actorId: string): void {
  requireUnfinished(game);
  if (game.draw_offer_by === actorId)
    throw new MutationError(
      'CHESS_OWN_DRAW_OFFER',
      'Only your multiplayer opponent may answer your multiplayer draw offer.'
    );
  if (
    !game.draw_offer_by ||
    !multiplayerPeople(game).includes(game.draw_offer_by)
  )
    throw new MutationError(
      'CHESS_NO_DRAW_OFFER',
      'No multiplayer draw offer is waiting.'
    );
}

export function acceptDraw(
  game: MultiplayerGame,
  actorId: string
): MultiplayerGame {
  requireOfferedDraw(game, actorId);
  return multiplayerSides(game).length > 2
    ? consentToDraw(game, actorId, multiplayerVotes(game, game.draw_votes))
    : drawByAgreement(game);
}

export function declineDraw(
  game: MultiplayerGame,
  actorId: string
): MultiplayerGame {
  requireOfferedDraw(game, actorId);
  return { ...game, draw_offer_by: '', draw_votes: null };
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
