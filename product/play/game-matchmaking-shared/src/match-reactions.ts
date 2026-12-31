import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { MATCH_ROOM_MODULE } from './match-room';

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

const messages = createMessageNamespace(MATCH_ROOM_MODULE);
export const ReactToMatch = messages('react', isReactionId);
export const MatchReaction = messages(
  'reaction',
  (value): value is { readonly from: string; readonly id: ReactionId } =>
    isPlainRecord(value) &&
    typeof value['from'] === 'string' &&
    isReactionId(value['id'])
);

export type ReactionBudget = { readonly count: number; readonly next: number };
export type ReactionStore = {
  read(player: string): Promise<ReactionBudget | undefined>;
  save(player: string, budget: ReactionBudget): Promise<void>;
};
