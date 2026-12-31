import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import {
  type GamePositionRules,
  gameSides,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import type { GameCommandContext } from '@product/spaces-shared/game';
import {
  spaceMembersRestricted,
  spaceSeatMemberIds,
} from '@product/spaces-shared/space-members-messages';
import * as z from 'zod';
import {
  assignedToTournament,
  changeArenaPause,
  withinArena,
} from './arena-membership';
import {
  competitiveGame,
  matchesClock,
  tournamentResults,
} from './competition-results';
import { gameSessionCmdNs, gameSessionEvtNs } from './game-session-commands';
import { refuseGameSession } from './game-session-result';
import {
  type GameSession,
  GameSessionsAttr,
  gameSessionTerminal,
} from './game-session-state';
import { withdrawEntrant } from './tournament-withdrawal';

const MAX_ENTRANTS = 6;
export function tournamentSize(seats: number, format?: 'swiss' | 'arena') {
  return format === 'swiss'
    ? { min: seats * 2, max: 8 }
    : { min: seats, max: format === 'arena' ? 8 : MAX_ENTRANTS };
}
const format = z.enum(['swiss', 'arena']).optional();
const durationMinutes = z
  .number()
  .int()
  .refine((value) => [5, 15, 30, 60].includes(value))
  .optional();

function validDuration(value: {
  format?: string | undefined;
  durationMinutes?: number | undefined;
}) {
  return (value.format === 'arena') === (value.durationMinutes !== undefined);
}

const id = z.string().min(1);
const tournamentOptions = z.array(z.string().min(1).max(128)).max(32);
const tournamentClock = z
  .object({
    minutes: z.number().int().min(0).max(180),
    increment: z.number().int().min(0).max(60),
  })
  .strict()
  .refine((c) => c.minutes > 0 || c.increment === 0)
  .optional();
const request = z.union([
  z
    .object({
      operation: z.literal('create'),
      game: id,
      format,
      durationMinutes,
      options: tournamentOptions.optional(),
      clock: tournamentClock,
      delayMinutes: z.number().int().min(1).max(10_080).optional(),
    })
    .strict()
    .refine(validDuration),
  z
    .object({
      operation: z.literal('pair'),
      id,
      players: z.array(id).min(2).max(4),
      previous: id.nullable(),
    })
    .strict(),
  z
    .object({ operation: z.enum(['start', 'close']), id, expected: id })
    .strict(),
  z.object({ operation: z.enum(['join', 'leave']), id }).strict(),
  z
    .object({ operation: z.literal('withdraw'), id, expected: id.optional() })
    .strict(),
  z
    .object({
      operation: z.enum(['pause', 'resume']),
      id,
      revision: z.number().int().nonnegative(),
    })
    .strict(),
]);
export type TournamentRequest = z.infer<typeof request>;
const index = z.number().int().nonnegative().nullable();
const tournament = z
  .object({
    id,
    game: id,
    format,
    durationMinutes,
    endsAt: z.number().finite().optional(),
    pauseRevision: z.number().int().nonnegative().optional(),
    pauses: z
      .array(
        z
          .object({
            person: id,
            first: z.number().int().nonnegative(),
            limit: index,
          })
          .strict()
      )
      .optional(),
    withdrawals: z
      .array(
        z.object({ person: id, first: z.number().int().nonnegative() }).strict()
      )
      .max(8)
      .optional(),
    options: tournamentOptions.optional(),
    players: z.array(id).max(8),
    clock: tournamentClock,
    seats: z.number().int().min(2).max(4),
    first: index,
    limit: index,
    createdAt: z.number(),
    startsAt: z.number().optional(),
  })
  .strict()
  .refine(validDuration)
  .refine(
    (e) =>
      (e.endsAt !== undefined) === (e.format === 'arena' && e.first !== null)
  );
export type Tournament = z.infer<typeof tournament>;
const tournaments = z.array(tournament);
const empty: Tournament[] = [];
const cache = new WeakMap<object, Tournament[]>();
function parseTournaments(value: unknown) {
  if (value === undefined) return empty;
  if (!Array.isArray(value)) return tournaments.parse(value);
  const existing = cache.get(value);
  if (existing) return existing;
  const parsed = tournaments.parse(value);
  cache.set(value, parsed);
  cache.set(parsed, parsed);
  return parsed;
}
export const TournamentsAttr = createAttrNamespace(
  GAME_PLATFORM_NAMESPACE,
  'custom'
).array('tournaments', parseTournaments);
export const ChangeTournament = gameSessionCmdNs(
  'tournament',
  (p): p is TournamentRequest => request.safeParse(p).success
);
export const TournamentChanged = gameSessionEvtNs(
  'tournament-changed',
  (p): p is Tournament => tournament.safeParse(p).success
);
export function reduceTournament(state: RoomState, update: Tournament) {
  const history = TournamentsAttr.from(state).filter(
    (entry) => entry.id !== update.id
  );
  if (update.first !== null || update.limit === null) history.unshift(update);
  return { ...state, ...TournamentsAttr(history) };
}
function changed(update: Tournament): HandleResult {
  return { ok: true, events: [TournamentChanged(update)], effects: [] };
}

function compatible(state: RoomState, players: readonly string[]) {
  const members = spaceSeatMemberIds(state);
  return players.every(
    (player) =>
      members.includes(player) &&
      !players.some((other) => spaceMembersRestricted(state, player, other))
  );
}

function register(
  state: RoomState,
  current: Tournament,
  actor: string,
  join: boolean
) {
  if (current.first !== null || current.players.includes(actor) === join)
    return refuseGameSession('registration changed');
  const players = current.players.filter((player) => player !== actor);
  if (join) {
    players.push(actor);
    if (
      players.length > tournamentSize(current.seats, current.format).max ||
      !compatible(state, players)
    )
      return refuseGameSession('registration unavailable');
  }
  return changed({ ...current, players });
}

function fence(
  state: RoomState,
  current: Tournament,
  start: boolean,
  now: number
) {
  const { history, current: game } = GameSessionsAttr.from(state);
  if (game && !gameSessionTerminal(game))
    return refuseGameSession('finish the current game first');
  const next = history.length + Number(game !== null);
  if (!start) return changed({ ...current, limit: next });
  if (current.startsAt !== undefined && now < current.startsAt)
    return refuseGameSession('the tournament cannot start yet');
  if (
    current.first !== null ||
    current.players.length <
      tournamentSize(current.seats, current.format).min ||
    !compatible(state, current.players)
  )
    return refuseGameSession('check the tournament roster');
  return changed({
    ...current,
    first: next,
    ...(current.durationMinutes
      ? { endsAt: now + current.durationMinutes * 60_000 }
      : {}),
  });
}

export function tournamentPosition(
  definition: GamePositionRules,
  initial: string,
  options: readonly string[]
): string | null {
  const configuration = definition.configuration;
  if (!configuration || !tournamentOptions.safeParse(options).success)
    return null;
  try {
    if (!definition.recognizes(initial)) return null;
    let position = initial;
    for (const option of options) {
      const next = configuration.apply(position, option);
      if (next === null || !definition.recognizes(next)) return null;
      position = next;
    }
    return definition.cooperative?.(position) ? null : position;
  } catch {
    return null;
  }
}

function eventSettings(
  choice: Extract<TournamentRequest, { operation: 'create' }>
) {
  return {
    ...(choice.durationMinutes
      ? { durationMinutes: choice.durationMinutes }
      : {}),
    ...(choice.format ? { format: choice.format } : {}),
    ...(choice.clock ? { clock: choice.clock } : {}),
    ...(choice.options !== undefined ? { options: [...choice.options] } : {}),
  };
}

function createTournament(
  ctx: GameCommandContext,
  choice: Extract<TournamentRequest, { operation: 'create' }>,
  rules: TurnGames
) {
  if (
    !validDuration(choice) ||
    !durationMinutes.safeParse(choice.durationMinutes).success
  )
    return refuseGameSession('invalid tournament duration');
  const definition = rules.byId(choice.game);
  if (choice.clock && !rules.turnsForPosition(definition.initial()))
    return refuseGameSession('this game has no turn clock');
  if (
    choice.options !== undefined &&
    tournamentPosition(definition, definition.initial(), choice.options) ===
      null
  )
    return refuseGameSession('invalid tournament options');
  return changed({
    id: ctx.commandId,
    ...eventSettings(choice),
    players: [ctx.identity],
    game: choice.game,
    seats: gameSides(definition).length,
    createdAt: ctx.ts,
    ...(choice.delayMinutes !== undefined
      ? { startsAt: ctx.ts + choice.delayMinutes * 60_000 }
      : {}),
    first: null,
    limit: null,
  });
}

function leaveTournament(
  state: RoomState,
  entry: Tournament,
  ctx: GameCommandContext,
  rules: TurnGames
) {
  if (
    assignedToTournament(
      GameSessionsAttr.from(state).current,
      entry,
      ctx.identity
    )
  )
    return refuseGameSession('finish your tournament game first');
  const result = withdrawEntrant(state, entry, ctx, rules);
  return result ? changed(result) : refuseGameSession('withdrawal unavailable');
}

export function handleTournament(
  state: RoomState,
  ctx: GameCommandContext,
  choice: Exclude<TournamentRequest, { operation: 'pair' }>,
  rules: TurnGames
): HandleResult {
  if (!spaceSeatMemberIds(state).includes(ctx.identity))
    return refuseGameSession('not in the space');
  const active = TournamentsAttr.from(state).find(
    (entry) => entry.limit === null
  );
  if (choice.operation === 'create') {
    if (active || !rules.offers(choice.game, 'vs-human'))
      return refuseGameSession('tournament unavailable');
    return createTournament(ctx, choice, rules);
  }
  if (!active || active.id !== choice.id)
    return refuseGameSession('tournament changed');
  if (choice.operation === 'withdraw') {
    const expected =
      active.format === 'arena' ? undefined : tournamentRevision(active);
    if (choice.expected !== expected)
      return refuseGameSession('tournament changed');
    return leaveTournament(state, active, ctx, rules);
  }
  return updateTournament(state, active, ctx, choice);
}

function updateTournament(
  state: RoomState,
  active: Tournament,
  ctx: GameCommandContext,
  choice: Exclude<
    TournamentRequest,
    { operation: 'create' | 'pair' | 'withdraw' }
  >
): HandleResult {
  if ('expected' in choice)
    return choice.expected === tournamentRevision(active)
      ? fence(state, active, choice.operation === 'start', ctx.ts)
      : refuseGameSession('tournament changed');
  if ('revision' in choice) {
    const update = changeArenaPause(state, active, ctx, choice);
    return update
      ? changed(update)
      : refuseGameSession('Arena participation changed');
  }
  return register(state, active, ctx.identity, choice.operation === 'join');
}

export function tournamentForPairing(
  state: RoomState,
  ctx: Pick<GameCommandContext, 'identity' | 'ts'>,
  rules: TurnGames,
  choice: Extract<TournamentRequest, { operation: 'pair' }>
) {
  const active = TournamentsAttr.from(state).find(
    (e) => e.id === choice.id && e.limit === null
  );
  if (
    !active ||
    active.first === null ||
    !withinArena(active, ctx.ts) ||
    active.seats !== choice.players.length
  )
    return null;
  if (
    new Set(choice.players).size !== active.seats ||
    !choice.players.every((p) => active.players.includes(p))
  )
    return null;
  if (!compatible(state, [ctx.identity, ...choice.players])) return null;
  if (!availablePairing(state, active, choice.players, rules)) return null;
  return active;
}

export function tournamentRevision(
  entry: Pick<Tournament, 'players' | 'first' | 'withdrawals' | 'pauseRevision'>
) {
  return JSON.stringify([
    entry.first,
    entry.players,
    ...(entry.withdrawals ?? []),
    ...(entry.pauseRevision ? [entry.pauseRevision] : []),
  ]);
}

function availablePairing(
  state: RoomState,
  entry: Tournament,
  players: readonly string[],
  rules: TurnGames
) {
  const scores = tournamentResults(entry, GameSessionsAttr.from(state), (fen) =>
    competitiveGame(rules, fen)
  );
  return scores.fixtures.some(
    (f) =>
      !f.game &&
      (f.round === undefined || f.round === scores.round) &&
      f.people.every((p, i) =>
        entry.format ? p === players[i] : players.includes(p)
      )
  );
}

function matchesTournamentSettings(entry: Tournament, game: GameSession) {
  return (
    game.mode === 'vs-human' &&
    entry.seats === game.sides.length &&
    matchesClock(entry, game) &&
    (entry.options === undefined || game.tournamentRules === entry.id)
  );
}

function eligibleArenaStart(
  entry: Tournament,
  game: GameSession,
  now: number | undefined
) {
  return (
    entry.format !== 'arena' ||
    (game.tournamentPairing === entry.id && withinArena(entry, now))
  );
}

function reservedOrder(game: GameSession, people: readonly string[]) {
  return (
    !game.tournamentSeats ||
    people.every((person, i) => person === game.tournamentSeats?.[i])
  );
}

export function tournamentStart(
  state: RoomState,
  game: GameSession,
  rules: TurnGames,
  now?: number
): GameSession {
  const entry = TournamentsAttr.from(state).find(
    (e) => e.first !== null && e.limit === null
  );
  if (!entry || !matchesTournamentSettings(entry, game)) return game;
  if (!eligibleArenaStart(entry, game, now)) return game;
  const definition = rules.forPosition(game.fen);
  if (entry.game !== definition.id || definition.cooperative?.(game.fen))
    return game;
  const people = game.sides.map((side) => game[side].person);
  if (
    game.sides.some((side) => game[side].kind !== 'person') ||
    !people.every((p) => entry.players.includes(p))
  )
    return game;
  if (!reservedOrder(game, people)) return game;
  if (!availablePairing(state, entry, people, rules)) return game;
  return { ...game, tournamentId: entry.id };
}
