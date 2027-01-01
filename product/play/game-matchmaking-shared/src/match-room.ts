import { asKeyword } from '@platform/keyword-shared/keyword';
import type { Message } from '@platform/message-shared/message';
import { createMessageNamespace } from '@platform/message-shared/message';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import { defineRoom } from '@platform/room-shared/module';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type {
  RoomPresenceDetails,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { positionEdition } from '@platform/turn-game-shared/game-capabilities';
import * as z from 'zod';
import { bothHaveMoved } from './game-state';
import { stakesOf } from './match-choice';
import {
  applyPgnDelta,
  MATCH_NOT_IN_ROOM,
  multiplayerGameFromRoom,
} from './match-intent';
import {
  MATCH_PRESENCE_KEY,
  type MatchPresence,
  matchPresence,
  matchPresenceSchema,
  notedPresence,
  restartedAbsences,
} from './match-presence';
import { encodeTurnTime } from './multiplayer-clock';
import { multiplayerPeople } from './multiplayer-roster';
import { RATING_DIFF_KEYS, SETTLED_IMMUTABLE_KEYS } from './settled-fields';
import {
  applySeatControlChanged,
  decideSeatControlChanged,
  SeatControlChanged,
  SubmitMatchDecision,
  simulationExecutionSchema,
} from './simulation-execution';
import { isDailyTimeControl } from './time-control';

export const MATCH_GAME_KEY = asKeyword('chess-match/game');

export const MATCH_ROOM_MODULE = 'chess-match';
const matchRoomMessages = createMessageNamespace(MATCH_ROOM_MODULE);

export type ReactionBudget = { readonly count: number; readonly next: number };
export type ReactionStore = {
  read(player: string): Promise<ReactionBudget | undefined>;
  save(player: string, budget: ReactionBudget): Promise<void>;
};

export const matchRoomTopic = (gameId: string): string =>
  `${MATCH_ROOM_MODULE}:${gameId}`;
export const matchRoomGameSchema = z.object({
  id: z.string().min(1),
  white_id: z.string(),
  black_id: z.string(),
  red_id: z.string().nullable().optional(),
  blue_id: z.string().nullable().optional(),
  fen: z.string(),
  pgn: z.string(),
  revision: z.number().int().nonnegative(),
  turn: z.string(),
  outcome: z.enum([
    'ongoing',
    'white',
    'black',
    'red',
    'blue',
    'draw',
    'aborted',
  ]),
  winners: z.string().nullable().optional(),
  reason: z.string().nullable(),
  time_control: z.string().nullable().optional(),
  white_ms: z.number().nullable().optional(),
  black_ms: z.number().nullable().optional(),
  red_ms: z.number().nullable().optional(),
  blue_ms: z.number().nullable().optional(),
  clock_at_ms: z.number().nullable().optional(),
  paused_at_ms: z.number().nullable(),
  draw_offer_by: z.string().nullable().optional(),
  draw_revision: z.number().int().nonnegative().optional(),
  rematch_offer_by: z.string().nullable().optional(),
  draw_votes: z.string().nullable().optional(),
  rematch_votes: z.string().nullable().optional(),
  rematch_of: z.string().nullable().optional(),
  white_rating: z.string().nullable().optional(),
  black_rating: z.string().nullable().optional(),
  red_rating: z.string().nullable().optional(),
  blue_rating: z.string().nullable().optional(),
  white_rating_diff: z.number().nullable().optional(),
  black_rating_diff: z.number().nullable().optional(),
  red_rating_diff: z.number().nullable().optional(),
  blue_rating_diff: z.number().nullable().optional(),
  setup_ready: z.string().nullable().optional(),
  turn_due_ms: z.number().nullable().optional(),
  turn_due_revision: z.number().int().nullable().optional(),
  stand_ins: z.string().nullable().optional(),
  seat_changes: z.number().int().nonnegative().nullable().optional(),
  stakes: z.string().nullable().optional(),
  turn_times: z.string().nullable().optional(),
  execution: simulationExecutionSchema.optional(),
  record_revision: z.number().int().nonnegative().optional(),
});
export type MatchRoomGame = z.infer<typeof matchRoomGameSchema>;
export const MultiplayerGameChanged = matchRoomMessages(
  'game-changed',
  (value): value is MatchRoomGame =>
    matchRoomGameSchema.safeParse(value).success
);

const submitMatchMoveSchema = z.object({
  gameId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  uci: z.string().min(1).max(256),
});
export type SubmitMatchMovePayload = z.infer<typeof submitMatchMoveSchema>;
export const SubmitMatchMove = matchRoomMessages(
  'submit-move',
  (value): value is SubmitMatchMovePayload =>
    submitMatchMoveSchema.safeParse(value).success
);

const matchMoveAppliedSchema = z.object({
  id: z.string().min(1),
  revision: z.number().int().nonnegative(),
  fen: z.string(),
  pgnDelta: z.string(),
  pgnMode: z.enum(['space', 'concat', 'trim-star', 'replace']).optional(),
  turn: z.string(),
  outcome: matchRoomGameSchema.shape.outcome,
  winners: matchRoomGameSchema.shape.winners,
  reason: z.string().nullable(),
  white_ms: z.number().nullable().optional(),
  black_ms: z.number().nullable().optional(),
  red_ms: z.number().nullable().optional(),
  blue_ms: z.number().nullable().optional(),
  clock_at_ms: z.number().nullable().optional(),
  draw_offer_by: z.string().nullable().optional(),
  draw_votes: z.string().nullable().optional(),
});
export type MatchMoveAppliedPayload = z.infer<typeof matchMoveAppliedSchema>;
export const MatchMoveApplied = matchRoomMessages(
  'move-applied',
  (value): value is MatchMoveAppliedPayload =>
    matchMoveAppliedSchema.safeParse(value).success
);

const connectedPeopleSchema = z.object({
  present: z.array(z.string().min(1)),
  departed: z.array(z.string().min(1)).optional(),
  connectedAt: z.record(z.string(), z.number().int().nonnegative()).optional(),
});
const MatchPeopleConnected = matchRoomMessages(
  'people-connected',
  (value): value is z.infer<typeof connectedPeopleSchema> =>
    connectedPeopleSchema.safeParse(value).success
);
const MatchPresenceChanged = matchRoomMessages(
  'presence-changed',
  (value): value is MatchPresence =>
    matchPresenceSchema.safeParse(value).success
);

export function matchRoomGame(state: RoomState): MatchRoomGame | null {
  const parsed = matchRoomGameSchema.safeParse(state[MATCH_GAME_KEY]);
  return parsed.success ? parsed.data : null;
}

type SetupSnapshot = Pick<MatchRoomGame, 'revision' | 'setup_ready'>;

export function readinessWithdrawn(
  current: SetupSnapshot,
  game: SetupSnapshot
): boolean {
  const sides = (g: SetupSnapshot) =>
    (g.setup_ready ?? '').split(',').filter((side) => side !== '').length;
  return current.revision === game.revision && sides(current) > sides(game);
}

function seatChangesLost(current: MatchRoomGame, game: MatchRoomGame): boolean {
  return (
    current.revision === game.revision &&
    (game.seat_changes ?? 0) < (current.seat_changes ?? 0)
  );
}

const SEAT_KEYS = [
  ['white', 'white_id'],
  ['black', 'black_id'],
  ['red', 'red_id'],
  ['blue', 'blue_id'],
] as const;

function ratingDiffChanged(
  current: MatchRoomGame,
  game: MatchRoomGame
): boolean {
  const allowFirstDiff = stakesOf(current) === 'rated';
  return RATING_DIFF_KEYS.some((key) => {
    const before = current[key] ?? null;
    const after = game[key] ?? null;
    if (before === after) return false;
    return before !== null || !allowFirstDiff;
  });
}

function settledCoreChanged(
  current: MatchRoomGame,
  game: MatchRoomGame
): boolean {
  const immutableDiff = SETTLED_IMMUTABLE_KEYS.some(
    (key) => (current[key] ?? null) !== (game[key] ?? null)
  );
  if (
    immutableDiff ||
    stakesOf(current) !== stakesOf(game) ||
    ratingDiffChanged(current, game)
  )
    return true;
  return SEAT_KEYS.some(([side, key]) => {
    const before = current[key] ?? null;
    const after = game[key] ?? null;
    return before !== after && after !== `deleted:${current.id}:${side}`;
  });
}

function isStaleUpdate(current: MatchRoomGame, game: MatchRoomGame): boolean {
  return (
    current.id !== game.id ||
    positionEdition(current.fen) !== positionEdition(game.fen) ||
    current.revision > game.revision ||
    (current.outcome !== 'ongoing' && settledCoreChanged(current, game)) ||
    readinessWithdrawn(current, game) ||
    seatChangesLost(current, game)
  );
}

function keepRoomFacts(
  current: MatchRoomGame,
  game: MatchRoomGame
): MatchRoomGame {
  const turnTimes = game.turn_times ?? current.turn_times;
  return {
    ...game,
    ...(turnTimes == null ? {} : { turn_times: turnTimes }),
    white_id: current.white_id.startsWith('deleted:')
      ? current.white_id
      : game.white_id,
    ...(current.red_id?.startsWith('deleted:')
      ? { red_id: current.red_id }
      : {}),
    ...(current.blue_id?.startsWith('deleted:')
      ? { blue_id: current.blue_id }
      : {}),
    black_id: current.black_id.startsWith('deleted:')
      ? current.black_id
      : game.black_id,
  };
}

function turnTimesAfterMove(
  before: MatchRoomGame,
  after: MatchRoomGame
): Pick<MatchRoomGame, 'turn_times'> {
  const reading = encodeTurnTime(
    multiplayerGameFromRoom(before),
    multiplayerGameFromRoom(after)
  );
  return reading === undefined
    ? {}
    : { turn_times: `${before.turn_times ?? ''}${reading}` };
}

function playing(state: RoomState, id: string): MatchRoomGame | null {
  const game = matchRoomGame(state);
  return game?.id === id && game.outcome === 'ongoing' ? game : null;
}

function moveClocks(delta: MatchMoveAppliedPayload) {
  return {
    ...(delta.white_ms === undefined ? {} : { white_ms: delta.white_ms }),
    ...(delta.black_ms === undefined ? {} : { black_ms: delta.black_ms }),
    ...(delta.red_ms === undefined ? {} : { red_ms: delta.red_ms }),
    ...(delta.blue_ms === undefined ? {} : { blue_ms: delta.blue_ms }),
    ...(delta.clock_at_ms === undefined
      ? {}
      : { clock_at_ms: delta.clock_at_ms }),
  };
}

function applyMatchMoveDelta(
  state: RoomState,
  delta: MatchMoveAppliedPayload
): RoomState {
  const current = playing(state, delta.id);
  if (
    current === null ||
    delta.revision !== current.revision + 1 ||
    positionEdition(current.fen) !== positionEdition(delta.fen)
  )
    return state;
  const next: MatchRoomGame = {
    ...current,
    revision: delta.revision,
    fen: delta.fen,
    pgn: applyPgnDelta(current.pgn, delta.pgnDelta, delta.pgnMode),
    turn: delta.turn,
    outcome: delta.outcome,
    winners: delta.winners,
    reason: delta.reason,
    ...moveClocks(delta),
    ...(delta.draw_offer_by === undefined
      ? {}
      : { draw_offer_by: delta.draw_offer_by, draw_revision: 0 }),
    ...(delta.draw_votes === undefined ? {} : { draw_votes: delta.draw_votes }),
  };
  return {
    ...state,
    [MATCH_GAME_KEY]: { ...next, ...turnTimesAfterMove(current, next) },
  };
}

function decideClientMove(
  state: RoomState,
  payload: SubmitMatchMovePayload,
  identity: string
) {
  const current = playing(state, payload.gameId);
  if (
    current === null ||
    current.paused_at_ms !== null ||
    current.revision !== payload.revision ||
    current.turn !== identity
  )
    return {
      ok: false as const,
      error: {
        type: ROOM_ERROR_TYPE.conflict,
        reason: 'move is not valid for the current match state',
      },
    };
  return { ok: true as const, events: [] };
}

function decideClientDecision(state: RoomState, gameId: string) {
  if (matchRoomGame(state)?.id !== gameId)
    return {
      ok: false as const,
      error: {
        type: ROOM_ERROR_TYPE.conflict,
        reason: 'this game is unavailable',
        code: MATCH_NOT_IN_ROOM,
      },
    };
  return { ok: true as const, events: [] };
}

function watchesPresence(game: MatchRoomGame): boolean {
  return game.outcome === 'ongoing' && !isDailyTimeControl(game.time_control);
}

function presenceAfter(
  state: RoomState,
  present: readonly string[],
  nowMs: number,
  details?: RoomPresenceDetails
): MatchPresence | null {
  const game = matchRoomGame(state);
  if (game === null) return null;
  const roster = rosterOf(game);
  const people = multiplayerPeople(roster);
  const moved = bothHaveMoved({ revision: game.revision, ...roster });
  return notedPresence(matchPresence(state), {
    present,
    people,
    nowMs,
    counted: moved && people.length === 2 && game.paused_at_ms === null,
    departed:
      moved && present.length > 0
        ? people.filter((person) => !present.includes(person))
        : (details?.departed ?? []),
    ...(details?.connectedAt === undefined
      ? {}
      : { connectedAt: details.connectedAt }),
  });
}

function absencesAfterPause(
  state: RoomState,
  current: MatchRoomGame,
  published: MatchRoomGame,
  nowMs: number
): readonly Message[] {
  const wasPaused = current.paused_at_ms !== null;
  if (!wasPaused || published.paused_at_ms !== null) return [];
  const restarted = restartedAbsences(matchPresence(state), nowMs);
  return restarted === null ? [] : [MatchPresenceChanged(restarted)];
}

function decidePresence(
  state: RoomState,
  payload: z.infer<typeof connectedPeopleSchema>,
  nowMs: number
) {
  const next = presenceAfter(state, payload.present, nowMs, {
    departed: payload.departed ?? [],
    connectedAt: payload.connectedAt ?? {},
  });
  return {
    ok: true as const,
    events: next === null ? [] : [MatchPresenceChanged(next)],
  };
}

function rosterOf(game: MatchRoomGame) {
  return {
    white_id: game.white_id,
    black_id: game.black_id,
    red_id: game.red_id ?? null,
    blue_id: game.blue_id ?? null,
  };
}

function invalidMatchCommand() {
  return {
    ok: false as const,
    error: {
      type: ROOM_ERROR_TYPE.invalidCommand,
      reason: 'only accepted multiplayer mutations change the match',
    },
  };
}

function decideServiceCommand(
  state: RoomState,
  payload: Message,
  nowMs: number
) {
  if (SeatControlChanged.is(payload))
    return decideSeatControlChanged(state, payload.payload);
  if (!MultiplayerGameChanged.is(payload)) return invalidMatchCommand();
  const game = payload.payload;
  const current = matchRoomGame(state);
  if (current === null)
    return { ok: true as const, events: [MultiplayerGameChanged(game)] };
  const published = isStaleUpdate(current, game)
    ? current
    : keepRoomFacts(current, game);
  return {
    ok: true as const,
    events: plainDeepEqual(current, published)
      ? []
      : [
          MultiplayerGameChanged(published),
          ...absencesAfterPause(state, current, published, nowMs),
        ],
  };
}

export const matchRoomModule = defineRoom<RoomState, Message, Message, string>({
  name: MATCH_ROOM_MODULE,
  initial: () => ({}),
  decide(state, command, identity) {
    if (SubmitMatchMove.is(command.payload))
      return decideClientMove(state, command.payload.payload, identity);
    if (SubmitMatchDecision.is(command.payload))
      return decideClientDecision(state, command.payload.payload.gameId);
    if (
      identity === ROOM_PRESENCE_IDENTITY &&
      MatchPeopleConnected.is(command.payload)
    )
      return decidePresence(state, command.payload.payload, command.ts);
    if (identity === ROOM_SERVICE_IDENTITY)
      return decideServiceCommand(state, command.payload, command.ts);
    return invalidMatchCommand();
  },
  reduce(state, event) {
    if (MultiplayerGameChanged.is(event)) {
      const current = matchRoomGame(state);
      if (current && isStaleUpdate(current, event.payload)) return state;
      return {
        ...state,
        [MATCH_GAME_KEY]: current
          ? keepRoomFacts(current, event.payload)
          : event.payload,
      };
    }
    if (MatchMoveApplied.is(event))
      return applyMatchMoveDelta(state, event.payload);
    if (MatchPresenceChanged.is(event))
      return { ...state, [MATCH_PRESENCE_KEY]: event.payload };
    if (SeatControlChanged.is(event))
      return applySeatControlChanged(state, event.payload);
    return state;
  },
  groupedSaves: {
    mayWait: (event) =>
      MatchMoveApplied.is(event) && event.payload.outcome === 'ongoing',
    keepers(state) {
      const game = matchRoomGame(state);
      return game === null ? [] : multiplayerPeople(rosterOf(game));
    },
  },
  connections: {
    knowsItsPeople: (state) => matchRoomGame(state) !== null,
    presenceCommand(state, present, ...rest) {
      const details = rest[2];
      const game = matchRoomGame(state);
      return game !== null &&
        watchesPresence(game) &&
        presenceAfter(state, present, 0, details) !== null
        ? MatchPeopleConnected({
            present,
            ...(details?.departed === undefined
              ? {}
              : { departed: details.departed }),
            ...(details?.connectedAt === undefined
              ? {}
              : { connectedAt: details.connectedAt }),
          })
        : null;
    },
  },
});
