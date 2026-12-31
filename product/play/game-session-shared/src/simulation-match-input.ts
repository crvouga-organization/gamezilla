import {
  createMessageNamespace,
  isMessageEnvelope,
  isPlainRecord,
} from '@platform/message-shared/message';
import { MATCH_ROOM_MODULE } from '@product/game-matchmaking-shared/match-room';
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
