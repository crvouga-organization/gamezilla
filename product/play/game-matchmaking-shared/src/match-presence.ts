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

type PresenceUpdate = {
  readonly present: readonly string[];
  readonly people: readonly string[];
  readonly nowMs: number;
  readonly counted: boolean;
  readonly departed?: readonly string[];
  readonly connectedAt?: Readonly<Record<string, number>>;
};

function waitedFor(
  before: MatchPresence,
  person: string,
  { people, nowMs, counted }: PresenceUpdate
): number {
  const was = before[person];
  const waited = was?.waitedMs ?? 0;
  if (!counted) return waited;
  const other = people.find((one) => one !== person);
  const waiting = other === undefined ? undefined : before[other];
  if (was === undefined || was.here || waiting?.here !== true) return waited;
  return waited + Math.max(0, nowMs - Math.max(was.since, waiting.since));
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

function changedConnections(
  before: MatchPresence,
  now: PresenceUpdate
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

export function notedPresence(
  before: MatchPresence,
  now: PresenceUpdate
): MatchPresence | null {
  const after = changedConnections(before, now);
  if (after === null) return null;
  for (const [person, entry] of Object.entries(after)) {
    const waitedMs = waitedFor(before, person, now);
    if (waitedMs > 0) after[person] = { ...entry, waitedMs };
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
