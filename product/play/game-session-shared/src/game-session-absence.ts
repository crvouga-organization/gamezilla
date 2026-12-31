import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import type { RoomState } from '@platform/room-shared/types';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import {
  SpaceMembersRoomAttr,
  spaceSeatMemberIds,
} from '@product/spaces-shared/space-members-messages';
import * as z from 'zod';
import { type GameSession, GameSessionsAttr } from './game-session-state';

const absencePauseSchema = z
  .object({
    pausedAt: z.number().nullable(),
    shifts: z.record(
      z.string(),
      z
        .object({
          since: z.number(),
          pausedMs: z.number().nonnegative(),
        })
        .strict()
    ),
  })
  .strict();
export const gameSessionAbsenceSchema = absencePauseSchema.extend({
  standInPause: absencePauseSchema.optional(),
});

type AbsencePause = z.infer<typeof absencePauseSchema>;
type GameSessionAbsence = z.infer<typeof gameSessionAbsenceSchema>;

const ns = createAttrNamespace(GAME_PLATFORM_NAMESPACE, 'custom');
export const GameSessionAbsenceAttr = ns.json(
  'absence-pause',
  (value): GameSessionAbsence =>
    value === undefined
      ? { pausedAt: null, shifts: {} }
      : gameSessionAbsenceSchema.parse(value)
);

function shiftedAwaySince(
  state: RoomState,
  person: string,
  pause: AbsencePause,
  startedAt: number | null = null
): number | null {
  const since = SpaceMembersRoomAttr.away.from(state)[person];
  if (since === undefined) return null;
  const shift = pause.shifts[person];
  const anchor = Math.max(since, startedAt ?? since);
  return anchor + (shift?.since === since ? shift.pausedMs : 0);
}

export function gameSessionAwaySince(
  state: RoomState,
  person: string
): number | null {
  const game = GameSessionsAttr.from(state).current;
  return shiftedAwaySince(
    state,
    person,
    GameSessionAbsenceAttr.from(state),
    game?.status === 'active' && game.sides.length === 2 ? game.startedAt : null
  );
}

export function resetClaimPausesAtKickoff(
  state: RoomState,
  game: GameSession | null
): RoomState {
  if (
    game?.status !== 'active' ||
    game.sides.length !== 2 ||
    game.startedAt === null ||
    GameSessionsAttr.from(state).current?.status !== 'configuring'
  )
    return {};
  const absence = GameSessionAbsenceAttr.from(state);
  if (absence.pausedAt === null && !Object.keys(absence.shifts).length)
    return {};
  return GameSessionAbsenceAttr({
    ...absence,
    shifts: {},
    pausedAt:
      absence.pausedAt === null
        ? null
        : Math.max(absence.pausedAt, game.startedAt),
  });
}

export function gameSessionStandInAwaySince(
  state: RoomState,
  person: string
): number | null {
  const absence = GameSessionAbsenceAttr.from(state);
  return shiftedAwaySince(state, person, absence.standInPause ?? absence);
}

export function gameSessionStandInHost(state: RoomState, game: GameSession) {
  if (!game.tournamentId && !game.tournamentPairing) return game.creator;
  return SpaceMembersRoomAttr.hostMemberId.from(state) ?? game.creator;
}

function resumeAbsencePause(
  previous: AbsencePause,
  away: Readonly<Record<string, number>>,
  now: number
): AbsencePause {
  if (previous.pausedAt === null) return previous;
  const shifts: AbsencePause['shifts'] = {};
  for (const [person, since] of Object.entries(away)) {
    const old = previous.shifts[person];
    shifts[person] = {
      since,
      pausedMs:
        (old?.since === since ? old.pausedMs : 0) +
        Math.max(0, now - Math.max(since, previous.pausedAt)),
    };
  }
  return { pausedAt: null, shifts };
}

function changeAbsencePause(
  previous: AbsencePause,
  away: Readonly<Record<string, number>>,
  shouldPause: boolean,
  now: number
): AbsencePause {
  if (!shouldPause) return resumeAbsencePause(previous, away, now);
  if (previous.pausedAt !== null) return previous;
  return { ...previous, pausedAt: now };
}

export function updateGameSessionAbsence(
  state: RoomState,
  {
    previous,
    available,
    game,
    now,
  }: {
    readonly previous: GameSessionAbsence;
    readonly available: boolean;
    readonly game: GameSession | null;
    readonly now: number;
  }
): GameSessionAbsence {
  const away = SpaceMembersRoomAttr.away.from(state);
  const seats = spaceSeatMemberIds(state);
  const everyoneAway =
    seats.length > 0 && seats.every((id) => Object.hasOwn(away, id));
  const pause = changeAbsencePause(
    previous,
    away,
    !available || everyoneAway,
    now
  );
  const absence = pause === previous ? previous : { ...previous, ...pause };
  const hostAway =
    game !== null && away[gameSessionStandInHost(state, game)] !== undefined;
  if (!hostAway && previous.standInPause === undefined) return absence;

  const standInBefore = previous.standInPause ?? {
    pausedAt: previous.pausedAt,
    shifts: previous.shifts,
  };
  const standInPause = changeAbsencePause(
    standInBefore,
    away,
    hostAway || absence.pausedAt !== null,
    now
  );
  return standInPause === previous.standInPause
    ? absence
    : { ...absence, standInPause };
}
