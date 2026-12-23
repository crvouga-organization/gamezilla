import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import { SpaceEnded } from '@libs/spaces-shared-ts/space-log-messages';
import {
  SpaceAwayChanged,
  SpaceHostObserved,
  SpaceMembersRoomAttr,
  SpaceSeatLeft,
  spaceSeatMemberIds,
} from '@libs/spaces-shared-ts/space-members-messages';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { withdrawArena } from './arena-membership';
import {
  changeGameSessionAbsence,
  GameSessionAbsenceAttr,
  updateGameSessionStandInPause,
} from './game-session-absence';
import { GameSessionAvailableAttr } from './game-session-availability';
import { GameSessionAbsencePaused } from './game-session-commands';
import { replaceGameSessionSide } from './game-session-configuration';
import { gameSessionOutcome } from './game-session-outcome';
import {
  expireGameSession,
  finishGameSession,
  gameSessionWinOrDraw,
} from './game-session-play';
import { withoutAbsentAgreements } from './game-session-rematch';
import { changedGameSessions } from './game-session-result';
import { gameSessionStandInEffects } from './game-session-stand-in';
import type { GameSession } from './game-session-state';
import {
  GameSessionsAttr,
  gameSessionPersonSide,
  gameSessionTerminal,
  OPEN_GAME_SESSION_SIDE,
  otherGameSessionSide,
} from './game-session-state';
import { withDeparture } from './game-session-withdrawal';
import {
  type Tournament,
  TournamentChanged,
  TournamentsAttr,
} from './space-tournament';

type Departure = ReturnType<typeof SpaceSeatLeft>['payload'] & {
  arenaId: string | undefined;
};

function departingTournament(
  state: RoomState,
  person: string,
  now: number
): Tournament | null {
  const entry = TournamentsAttr.from(state).find((e) => e.limit === null);
  if (!entry?.players.includes(person)) return null;
  if (entry.first === null)
    return { ...entry, players: entry.players.filter((p) => p !== person) };
  return withdrawArena(state, entry, person, now);
}

function resignation(
  game: GameSession,
  side: GameSession['turn'] | null,
  now: number,
  rules: TurnGames
): GameSession {
  if (side === null)
    return finishGameSession(game, 'draw', now, 'participant withdrew');
  const outcome =
    game.sides.length === 2
      ? gameSessionWinOrDraw(
          game,
          otherGameSessionSide(side),
          'resignation',
          rules
        )
      : gameSessionOutcome(
          game.sides.filter((other) => other !== side),
          'resignation',
          game.sides
        );
  return finishGameSession(game, outcome, now);
}

function departingSetup(
  game: GameSession,
  { memberId: person, arenaId }: Departure,
  now: number
): GameSession {
  if (
    game.creator === person ||
    (arenaId &&
      game.tournamentPairing === arenaId &&
      game.tournamentSeats?.includes(person))
  )
    return finishGameSession(game, 'cancelled', now);
  return game.sides.reduce(
    (g, side) =>
      g[side].person === person
        ? replaceGameSessionSide(g, side, OPEN_GAME_SESSION_SIDE)
        : g,
    game
  );
}

function departingGameSession(
  game: GameSession,
  departure: Departure,
  now: number,
  rules: TurnGames
): GameSession {
  if (game.status === 'configuring')
    return departingSetup(game, departure, now);
  const { memberId: person, by } = departure;
  const side = gameSessionPersonSide(game, person);
  if (side !== null) {
    if (game.tournamentId && by !== undefined && by !== person)
      return resignation(game, gameSessionPersonSide(game, by), now, rules);
    if (game.sides.length > 2)
      return finishGameSession(game, 'draw', now, 'participant withdrew');
  }
  if (!game.tournamentId && game.creator === person)
    return finishGameSession(game, 'cancelled', now);
  return side === null ? game : resignation(game, side, now, rules);
}

function spaceWaiting(state: RoomState): boolean {
  const seats = spaceSeatMemberIds(state);
  const away = SpaceMembersRoomAttr.away.from(state);
  return seats.length > 0 && seats.every((id) => Object.hasOwn(away, id));
}

function absenceAvailabilityChange(state: RoomState, pausedAt: number | null) {
  const waiting = spaceWaiting(state);
  if (waiting && pausedAt === null) return false;
  if (!waiting && pausedAt !== null && GameSessionAvailableAttr.from(state))
    return true;
  return null;
}

function hostAbsenceChange(
  state: RoomState,
  game: GameSession | null,
  now: number
) {
  const previous = GameSessionAbsenceAttr.from(state);
  const available = absenceAvailabilityChange(state, previous.pausedAt);
  const sharedAbsence =
    available === null
      ? previous
      : changeGameSessionAbsence(state, available, now, previous);
  const absence = updateGameSessionStandInPause(state, {
    previous,
    absence: sharedAbsence,
    game,
    now,
  });
  return absence === previous ? null : absence;
}

function awayChangeResult(
  state: RoomState,
  ctx: GameCommandContext,
  rules: TurnGames,
  scope: 'all' | 'tournament'
): HandleResult | null {
  const game = GameSessionsAttr.from(state).current;
  if (scope === 'tournament' && !game?.tournamentId && !game?.tournamentPairing)
    return null;
  const absence = hostAbsenceChange(state, game, ctx.ts);
  const next =
    absence === null ? state : { ...state, ...GameSessionAbsenceAttr(absence) };
  return {
    ok: true,
    events: absence === null ? [] : [GameSessionAbsencePaused({ absence })],
    effects: gameSessionStandInEffects(next, game, rules),
  };
}

function endedOrLeftGameSession(
  state: RoomState,
  departure: Departure | null,
  ctx: GameCommandContext,
  rules: TurnGames
): HandleResult | null {
  const games = GameSessionsAttr.from(state);
  const game = games.current;
  if (game === null || gameSessionTerminal(game)) return null;
  const expired = expireGameSession(game, ctx.ts, rules);
  if (gameSessionTerminal(expired))
    return changedGameSessions({ ...games, current: expired }, ctx, rules);
  const next =
    departure === null
      ? finishGameSession(expired, 'cancelled', ctx.ts)
      : departingGameSession(expired, departure, ctx.ts, rules);
  if (next === game) return awayChangeResult(state, ctx, rules, 'tournament');
  return withDeparture(
    changedGameSessions({ ...games, current: next }, ctx, rules),
    next,
    departure
  );
}

function activeArenaId(entry: ReturnType<typeof departingTournament>) {
  return entry?.format === 'arena' && entry.first !== null
    ? entry.id
    : undefined;
}

function withPresentAgreements(
  state: RoomState,
  result: HandleResult | null
): HandleResult | null {
  const dropped = withoutAbsentAgreements(state);
  if (dropped === null || (result !== null && !result.ok)) return result;
  return {
    ok: true,
    events: [...(result?.events ?? []), dropped],
    effects: result?.effects ?? [],
  };
}

export function reactGameSessionToSpaceEvent(
  state: RoomState,
  ctx: GameCommandContext,
  event: Message,
  rules: TurnGames
): HandleResult | null {
  const result = gameSessionSpaceReaction(state, ctx, event, rules);
  return SpaceAwayChanged.is(event) || SpaceSeatLeft.is(event)
    ? withPresentAgreements(state, result)
    : result;
}

function gameSessionSpaceReaction(
  state: RoomState,
  ctx: GameCommandContext,
  event: Message,
  rules: TurnGames
): HandleResult | null {
  if (SpaceAwayChanged.is(event))
    return awayChangeResult(state, ctx, rules, 'all');
  if (SpaceHostObserved.is(event))
    return awayChangeResult(state, ctx, rules, 'tournament');
  if (SpaceEnded.is(event))
    return endedOrLeftGameSession(state, null, ctx, rules);
  if (!SpaceSeatLeft.is(event)) return null;
  const entry = departingTournament(state, event.payload.memberId, ctx.ts);
  const arenaId = activeArenaId(entry);
  const result = endedOrLeftGameSession(
    state,
    { ...event.payload, arenaId },
    ctx,
    rules
  );
  if (!entry || (result && !result.ok)) return result;
  return {
    ok: true,
    events: [...(result?.events ?? []), TournamentChanged(entry)],
    effects: result?.effects ?? [],
  };
}
