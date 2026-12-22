import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import type { MultiplayerGame } from './game-state';
import {
  endMultiplayerGame,
  matchPhase,
  otherPerson,
  requireUnfinished,
} from './game-state';
import { multiplayerSideOf, multiplayerSides } from './multiplayer-roster';
import { isDailyTimeControl } from './time-control';

export const EVERYONE_LEFT = 'everyone else left';
export const STAYED_AWAY = 'opponent stayed away';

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
