import { asKeyword } from '@platform/keyword-shared/keyword';
import type { RoomState } from '@platform/room-shared/types';
import * as z from 'zod';
import { type MultiplayerGame, matchPhase, otherPerson } from './game-state';
import { multiplayerSideOf, multiplayerSides } from './multiplayer-roster';
import { isDailyTimeControl } from './time-control';

export const EVERYONE_LEFT = 'everyone else left';
export const STAYED_AWAY = 'opponent stayed away';
export const DRAWN_BY_ABSENCE = 'drawn while a player stayed away';

export const MATCH_PRESENCE_KEY = asKeyword('chess-match/presence');

const connectionSchema = z.object({
  here: z.boolean(),
  since: z.number().int().nonnegative(),
  waitedMs: z.number().int().nonnegative().optional(),
});
type MatchConnection = z.infer<typeof connectionSchema>;
export const matchPresenceSchema = z.record(z.string(), connectionSchema);

export type MatchPresence = z.infer<typeof matchPresenceSchema>;

export function matchPresence(state: RoomState): MatchPresence {
  const parsed = matchPresenceSchema.safeParse(state[MATCH_PRESENCE_KEY]);
  return parsed.success ? parsed.data : {};
}

function waitedFor(
  before: MatchPresence,
  person: string,
  {
    people,
    nowMs,
  }: { readonly people: readonly string[]; readonly nowMs: number }
): number {
  const was = before[person];
  const waited = was?.waitedMs ?? 0;
  const other = people.find((one) => one !== person);
  const waiting = other === undefined ? undefined : before[other];
  if (was === undefined || was.here || waiting?.here !== true) return waited;
  return waited + Math.max(0, nowMs - Math.max(was.since, waiting.since));
}

function noted(
  was: MatchConnection | undefined,
  now: {
    readonly here: boolean;
    readonly nowMs: number;
    readonly waited: number;
  }
): MatchConnection {
  return {
    here: now.here,
    since: was?.here === now.here ? was.since : now.nowMs,
    ...(now.waited > 0 ? { waitedMs: now.waited } : {}),
  };
}

export function notedPresence(
  before: MatchPresence,
  now: {
    readonly present: readonly string[];
    readonly people: readonly string[];
    readonly nowMs: number;
    readonly counted: boolean;
  }
): MatchPresence | null {
  const { present, people, nowMs, counted } = now;
  const changed =
    Object.keys(before).some((person) => !people.includes(person)) ||
    people.some(
      (person) => (before[person]?.here ?? false) !== present.includes(person)
    );
  if (!changed) return null;
  const after: MatchPresence = {};
  for (const person of people) {
    const was = before[person];
    const here = present.includes(person);
    if (was === undefined && !here) continue;
    const waited = counted
      ? waitedFor(before, person, now)
      : (was?.waitedMs ?? 0);
    after[person] = noted(was, { here, nowMs, waited });
  }
  return after;
}

export function restartedAbsences(
  before: MatchPresence,
  nowMs: number
): MatchPresence | null {
  const away = Object.entries(before).filter(([, was]) => !was.here);
  if (away.length === 0) return null;
  return {
    ...before,
    ...Object.fromEntries(
      away.map(([person, was]) => [person, { ...was, since: nowMs }])
    ),
  };
}

export const MATCH_AWAY_MS = {
  grace: 60_000,
  allowance: 120_000,
  minimum: 15_000,
} as const;

function awayGraceMs(connection: MatchConnection | undefined): number {
  const left = MATCH_AWAY_MS.allowance - (connection?.waitedMs ?? 0);
  return Math.min(MATCH_AWAY_MS.grace, Math.max(MATCH_AWAY_MS.minimum, left));
}

function heldUpByAbsence(game: MultiplayerGame): boolean {
  return (
    multiplayerSides(game).length === 2 &&
    game.turn !== '' &&
    matchPhase(game) === 'playing' &&
    !isDailyTimeControl(game.time_control)
  );
}

function opponentAwaySince(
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
