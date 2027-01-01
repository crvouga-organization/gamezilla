import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  createMessageNamespace,
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import type { RoomModule, RoomState } from '@platform/room-shared/types';
import type {
  PlayedPosition,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  encodePgnDelta,
  isDoAuthoritativeTurnGame,
  multiplayerGameFromRoom,
} from '@product/game-matchmaking-shared/match-intent';
import {
  MATCH_GAME_KEY,
  MATCH_ROOM_MODULE,
  MatchMoveApplied,
  type MatchMoveAppliedPayload,
  type MatchRoomGame,
  matchRoomGame,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';
import { encodeTurnTime } from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerOwner } from '@product/game-matchmaking-shared/multiplayer-roster';
import { SubmitSimulationInput } from '@product/game-simulation-shared/simulation-messages';

export type MatchSimulationControl = {
  readonly spaceId?: string | undefined;
  readonly clientId: string;
  readonly token: string;
};

const nonempty = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

export const SubmitMatchSimulationInput = createMessageNamespace(
  'match-simulation'
)(
  'input',
  (
    value
  ): value is MatchSimulationControl & {
    readonly input: ReturnType<typeof SubmitSimulationInput>;
  } =>
    isPlainRecord(value) &&
    (value['spaceId'] === undefined || nonempty(value['spaceId'])) &&
    nonempty(value['clientId']) &&
    nonempty(value['token']) &&
    isMessageEnvelope(value['input']) &&
    SubmitSimulationInput.is(value['input'])
);

function sameOptional<T>(
  left: T | null | undefined,
  right: T | null | undefined
): boolean {
  return (left ?? null) === (right ?? null);
}

export function buildMoveApplied(
  before: MatchRoomGame,
  after: MultiplayerGame
): MatchMoveAppliedPayload {
  const { pgnDelta, pgnMode } = encodePgnDelta(before.pgn, after.pgn);
  return {
    id: after.id,
    revision: after.revision,
    fen: after.fen,
    pgnDelta,
    ...(pgnMode === undefined ? {} : { pgnMode }),
    turn: after.turn,
    outcome: after.outcome,
    ...(sameOptional(after.winners, before.winners)
      ? {}
      : { winners: after.winners }),
    reason: after.reason,
    ...(sameOptional(after.white_ms, before.white_ms)
      ? {}
      : { white_ms: after.white_ms }),
    ...(sameOptional(after.black_ms, before.black_ms)
      ? {}
      : { black_ms: after.black_ms }),
    ...(sameOptional(after.red_ms, before.red_ms)
      ? {}
      : { red_ms: after.red_ms }),
    ...(sameOptional(after.blue_ms, before.blue_ms)
      ? {}
      : { blue_ms: after.blue_ms }),
    ...(sameOptional(after.clock_at_ms, before.clock_at_ms)
      ? {}
      : { clock_at_ms: after.clock_at_ms }),
    ...(sameOptional(after.draw_offer_by, before.draw_offer_by)
      ? {}
      : { draw_offer_by: after.draw_offer_by }),
    ...(sameOptional(after.draw_votes, before.draw_votes)
      ? {}
      : { draw_votes: after.draw_votes }),
  };
}

const COMPACT_MOVE_VERSION = 2 as const;
const FLAG_CLEAR_DRAW_OFFER = 1;
const MAX_UCI_LENGTH = 256;

export type MatchMoveCompactClocks = readonly [
  whiteMs: number,
  blackMs: number,
  clockAtMs: number,
];

export type MatchMoveCompactPayload =
  | readonly [typeof COMPACT_MOVE_VERSION, string]
  | readonly [typeof COMPACT_MOVE_VERSION, string, MatchMoveCompactClocks]
  | readonly [
      typeof COMPACT_MOVE_VERSION,
      string,
      MatchMoveCompactClocks | null,
      number,
    ];

function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isValidClocks(value: unknown): value is MatchMoveCompactClocks {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    isSafeNonNegativeInt(value[0]) &&
    isSafeNonNegativeInt(value[1]) &&
    isSafeNonNegativeInt(value[2])
  );
}

function isValidFlags(value: unknown): value is number {
  return isSafeNonNegativeInt(value) && (value & ~FLAG_CLEAR_DRAW_OFFER) === 0;
}

function isValidUci(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= MAX_UCI_LENGTH
  );
}

function isMatchMoveCompactPayload(
  value: unknown
): value is MatchMoveCompactPayload {
  if (!Array.isArray(value) || value[0] !== COMPACT_MOVE_VERSION) return false;
  if (!isValidUci(value[1])) return false;
  if (value.length === 2) return true;
  if (value.length === 3) return isValidClocks(value[2]);
  if (value.length !== 4) return false;
  return (
    (value[2] === null || isValidClocks(value[2])) && isValidFlags(value[3])
  );
}

export const MatchMoveCompact = createMessageNamespace(MATCH_ROOM_MODULE)(
  'mv',
  isMatchMoveCompactPayload
);

function hasOngoingNextRevision(
  before: MatchRoomGame,
  after: MultiplayerGame,
  uci: string
): boolean {
  return (
    before.id === after.id &&
    isValidUci(uci) &&
    before.outcome === 'ongoing' &&
    after.outcome === 'ongoing' &&
    after.reason === null &&
    after.revision === before.revision + 1
  );
}

function hasNoUnsupportedFields(
  before: MatchRoomGame,
  after: MultiplayerGame
): boolean {
  return [
    before.red_id,
    before.blue_id,
    after.red_id,
    after.blue_id,
    before.red_ms,
    before.blue_ms,
    after.red_ms,
    after.blue_ms,
    before.winners,
    after.winners,
    before.draw_votes,
    after.draw_votes,
    before.setup_ready,
  ].every((field) => field === undefined || field === null);
}

function isEligibleOngoingMove(
  before: MatchRoomGame,
  after: MultiplayerGame,
  uci: string
): boolean {
  return (
    hasOngoingNextRevision(before, after, uci) &&
    hasNoUnsupportedFields(before, after) &&
    encodePgnDelta(before.pgn, after.pgn).pgnMode !== 'replace'
  );
}

function encodeClocks(
  before: MatchRoomGame,
  after: MultiplayerGame
):
  | { readonly ok: true; readonly value: MatchMoveCompactClocks | null }
  | { readonly ok: false } {
  const unchanged =
    sameOptional(after.white_ms, before.white_ms) &&
    sameOptional(after.black_ms, before.black_ms) &&
    sameOptional(after.clock_at_ms, before.clock_at_ms);
  if (unchanged) return { ok: true, value: null };
  if (
    !isSafeNonNegativeInt(after.white_ms) ||
    !isSafeNonNegativeInt(after.black_ms) ||
    !isSafeNonNegativeInt(after.clock_at_ms)
  ) {
    return { ok: false };
  }
  return {
    ok: true,
    value: [after.white_ms, after.black_ms, after.clock_at_ms],
  };
}

function encodeFlags(
  before: MatchRoomGame,
  after: MultiplayerGame
): number | null {
  if (sameOptional(after.draw_offer_by, before.draw_offer_by)) return 0;
  return after.draw_offer_by === '' ? FLAG_CLEAR_DRAW_OFFER : null;
}

export function encodeCompactMatchMove(
  before: MatchRoomGame,
  after: MultiplayerGame,
  uci: string,
  rules?: TurnGames
): MatchMoveCompactPayload | null {
  if (!isEligibleOngoingMove(before, after, uci)) return null;
  if (rules !== undefined && !isDoAuthoritativeTurnGame(before, rules)) {
    return null;
  }
  const clocks = encodeClocks(before, after);
  const flags = encodeFlags(before, after);
  if (!clocks.ok || flags === null) return null;
  if (flags !== 0) return [COMPACT_MOVE_VERSION, uci, clocks.value, flags];
  if (clocks.value !== null) return [COMPACT_MOVE_VERSION, uci, clocks.value];
  return [COMPACT_MOVE_VERSION, uci];
}

export function buildMoveEvent(
  current: MatchRoomGame,
  next: MultiplayerGame,
  uci: string,
  rules: TurnGames
): Message {
  const compact = encodeCompactMatchMove(current, next, uci, rules);
  return compact === null
    ? MatchMoveApplied(buildMoveApplied(current, next))
    : MatchMoveCompact(compact);
}

function buildNextMatchGame(
  current: MatchRoomGame,
  played: PlayedPosition,
  clocks: MatchMoveCompactClocks | null,
  flags: number
): MatchRoomGame {
  const roster = multiplayerGameFromRoom(current);
  const clearDrawOffer = (flags & FLAG_CLEAR_DRAW_OFFER) !== 0;
  const next: MatchRoomGame = {
    ...current,
    revision: current.revision + 1,
    fen: played.position,
    pgn: played.history,
    turn: multiplayerOwner(roster, played.turn),
    outcome: 'ongoing',
    reason: null,
    ...(clocks === null
      ? {}
      : {
          white_ms: clocks[0],
          black_ms: clocks[1],
          clock_at_ms: clocks[2],
        }),
    ...(clearDrawOffer ? { draw_offer_by: '', draw_revision: 0 } : {}),
  };
  const reading = encodeTurnTime(roster, multiplayerGameFromRoom(next));
  return reading === undefined
    ? next
    : { ...next, turn_times: `${current.turn_times ?? ''}${reading}` };
}

export function applyCompactMatchMove(
  state: RoomState,
  payload: MatchMoveCompactPayload,
  rules: TurnGames
): RoomState {
  const current = matchRoomGame(state);
  if (current === null || current.outcome !== 'ongoing') return state;
  assert.ok(
    isDoAuthoritativeTurnGame(current, rules),
    'compact match move requires a DO-authoritative turn game'
  );
  assert.ok(
    (current.red_id ?? null) === null && (current.blue_id ?? null) === null,
    'compact match move requires a two-player game'
  );
  assert.ok(
    (current.draw_votes ?? null) === null,
    'compact match move requires draw_votes to be null'
  );
  const turns = present(
    rules.turnsForPosition(current.fen),
    'turn rules for compact match move'
  );
  const [, uci, clocks = null, flags = 0] = payload;
  const played = present(
    turns.play(current.fen, uci, current.pgn, []),
    'compact match move must be legal'
  );
  assert.ok(
    rules.forPosition(played.position) === turns,
    'compact match move changed rules edition'
  );
  assert.ok(played.winner === null, 'compact match move must remain ongoing');
  return {
    ...state,
    [MATCH_GAME_KEY]: buildNextMatchGame(current, played, clocks, flags),
  };
}

export function createMatchRoomModule(
  rules?: TurnGames
): RoomModule<RoomState, Message, Message, string> {
  const grouped = present(
    matchRoomModule.groupedSaves,
    'matchRoomModule groupedSaves'
  );
  return {
    ...matchRoomModule,
    reduce(state, event) {
      if (MatchMoveCompact.is(event)) {
        assert.defined(
          rules,
          'MatchMoveCompact requires TurnGames rules in createMatchRoomModule'
        );
        return applyCompactMatchMove(state, event.payload, rules);
      }
      return matchRoomModule.reduce(state, event);
    },
    groupedSaves: {
      mayWait: (event) =>
        (MatchMoveApplied.is(event) && event.payload.outcome === 'ongoing') ||
        MatchMoveCompact.is(event),
      keepers: (state) => grouped.keepers(state),
    },
  };
}

const matchRoomMessages = createMessageNamespace(MATCH_ROOM_MODULE);
export const REACTION_IDS = [
  'good-game',
  'well-played',
  'thanks',
  'oops',
  'good-luck',
  'nice-move',
] as const;
export type ReactionId = (typeof REACTION_IDS)[number];
export const REACTION_POLICY = Object.freeze({
  perPlayer: 3,
  intervalMs: 12_000,
  signOffMs: 10_000,
});

function isReactionId(value: unknown): value is ReactionId {
  return REACTION_IDS.some((id) => id === value);
}

export const ReactToMatch = matchRoomMessages('react', isReactionId);
export const MatchReaction = matchRoomMessages(
  'reaction',
  (value): value is { readonly from: string; readonly id: ReactionId } =>
    isPlainRecord(value) &&
    typeof value['from'] === 'string' &&
    isReactionId(value['id'])
);
