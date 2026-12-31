import {
  createMessageNamespace,
  isMessageEnvelope,
  isPlainRecord,
} from '@platform/message-shared/message';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { encodePgnDelta } from '@product/game-matchmaking-shared/match-intent';
import {
  MATCH_ROOM_MODULE,
  type MatchMoveAppliedPayload,
  type MatchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import { SubmitSimulationInput } from '@product/game-simulation-shared/simulation-messages';

export type MatchSimulationControl = {
  readonly spaceId: string;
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
    nonempty(value['spaceId']) &&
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
export const REACTION_LIMIT = 3;
export const REACTION_INTERVAL_MS = 12_000;
export const SIGN_OFF_MS = 10_000;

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
