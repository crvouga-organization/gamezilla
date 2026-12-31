import { asKeyword } from '@platform/keyword-shared/keyword';
import type { RoomState } from '@platform/room-shared/types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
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

function validConnectedAt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

type PresenceStep = {
  readonly entry?: MatchPresence[string];
  readonly changed: boolean;
  readonly away: boolean;
  readonly ephemeral: boolean;
};

function stepPersonPresence(
  was: MatchPresence[string] | undefined,
  here: boolean,
  departed: boolean,
  nowMs: number
): PresenceStep {
  if (was === undefined) {
    if (here) return { changed: false, away: false, ephemeral: true };
    if (!departed) return { changed: false, away: false, ephemeral: false };
    return {
      entry: { here: false, since: nowMs },
      changed: true,
      away: true,
      ephemeral: false,
    };
  }
  if (was.here === here) {
    return { entry: was, changed: false, away: !here, ephemeral: false };
  }
  return {
    entry: { here, since: nowMs },
    changed: true,
    away: !here,
    ephemeral: false,
  };
}

export function notedPresence(
  before: MatchPresence,
  now: {
    readonly present: readonly string[];
    readonly people: readonly string[];
    readonly nowMs: number;
    readonly departed?: readonly string[];
    readonly connectedAt?: Readonly<Record<string, number>>;
  }
): MatchPresence | null {
  const after: MatchPresence = {};
  const departedSet = new Set(now.departed);
  const ephemeralPresent: string[] = [];
  let changed = Object.keys(before).some(
    (person) => !now.people.includes(person)
  );
  let anyAwayAfter = false;
  for (const person of now.people) {
    const step = stepPersonPresence(
      before[person],
      now.present.includes(person),
      departedSet.has(person),
      now.nowMs
    );
    if (step.entry !== undefined) after[person] = step.entry;
    if (step.changed) changed = true;
    if (step.away) anyAwayAfter = true;
    if (step.ephemeral) ephemeralPresent.push(person);
  }
  if (anyAwayAfter) {
    for (const person of ephemeralPresent) {
      after[person] = {
        here: true,
        since: validConnectedAt(now.connectedAt?.[person], now.nowMs),
      };
      changed = true;
    }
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
