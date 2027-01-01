import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import type { MultiplayerGame } from './game-state';
import {
  bothHaveMoved,
  endMultiplayerGame,
  matchActions,
  matchPhase,
  otherPerson,
  requireUnfinished,
  STAYED_AWAY,
} from './game-state';
import { stayedPeople } from './multiplayer-clock';
import {
  multiplayerPeople,
  multiplayerSideOf,
  multiplayerSides,
  multiplayerVotes,
} from './multiplayer-roster';
import { isDailyTimeControl } from './time-control';

export function resignGame(
  game: MultiplayerGame,
  actorId: string,
  started = bothHaveMoved(game)
): MultiplayerGame {
  requireUnfinished(game);
  if (matchActions(game, started).leave !== 'resign')
    throw new MutationError(
      'CHESS_ABORT_INSTEAD',
      'Abort the multiplayer game instead: resigning waits until play begins.'
    );
  if (multiplayerSides(game).length > 2)
    return endMultiplayerGame(game, 'draw', 'participant withdrew');
  return endMultiplayerGame(
    game,
    game.white_id === actorId ? 'black' : 'white',
    'resignation'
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
  return endMultiplayerGame(game, 'aborted', 'abort');
}

function drawByAgreement(game: MultiplayerGame): MultiplayerGame {
  return endMultiplayerGame(game, 'draw', 'agreement');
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

export const MATCH_PRESENCE_KEY = asKeyword('chess-match/presence');

export const MATCH_AWAY_CLAIM_MS = 60_000;

const UNKNOWN_PEOPLE_LIMIT = 8;

const connectionSchema = z.object({
  here: z.boolean(),
  since: z.number().int().nonnegative(),
});
export const matchPresenceSchema = z.record(z.string(), connectionSchema);

export type MatchPresence = z.infer<typeof matchPresenceSchema>;

export function matchPresence(state: RoomState): MatchPresence {
  const parsed = matchPresenceSchema.safeParse(state[MATCH_PRESENCE_KEY]);
  return parsed.success ? parsed.data : {};
}

export function notedPresence(
  before: MatchPresence,
  now: {
    readonly present: readonly string[];
    readonly people: readonly string[] | null;
    readonly nowMs: number;
  }
): MatchPresence | null {
  const people =
    now.people ??
    [...new Set([...Object.keys(before), ...now.present])].slice(
      0,
      UNKNOWN_PEOPLE_LIMIT
    );
  const after: MatchPresence = {};
  let changed = Object.keys(before).some((person) => !people.includes(person));
  for (const person of people) {
    const was = before[person];
    const here = now.present.includes(person);
    if (was === undefined && !here) continue;
    if (was?.here === here) {
      after[person] = was;
      continue;
    }
    after[person] = { here, since: now.nowMs };
    changed = true;
  }
  return changed ? after : null;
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
    MATCH_AWAY_CLAIM_MS
  );
}

export function claimWin(
  game: MultiplayerGame,
  person: string,
  at: { readonly presence: MatchPresence; readonly nowMs: number }
): MultiplayerGame {
  requireUnfinished(game);
  const claimAt = awayClaimAtMs(game, person, at.presence);
  if (claimAt === null || at.nowMs < claimAt)
    throw new MutationError(
      'CHESS_OPPONENT_MAY_RETURN',
      'Your opponent may still return.'
    );
  const side = multiplayerSideOf(game, person);
  if (side === null) return game;
  return endMultiplayerGame(game, side, STAYED_AWAY);
}
