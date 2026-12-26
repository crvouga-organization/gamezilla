import { companionSearch } from '@product/game-analysis-shared/companion-search';
import { decodeQuoridor } from './quoridor';
import {
  evaluateQuoridor,
  pickQuoridorAction,
  type QuoridorEvaluation,
  quoridorReplies,
} from './quoridor-bot';

function validOutcome(value: object) {
  return (
    'win' in value &&
    typeof value.win === 'boolean' &&
    'winningReply' in value &&
    (value.winningReply === null || typeof value.winningReply === 'string')
  );
}

function valid(value: unknown): value is QuoridorEvaluation {
  if (!value || typeof value !== 'object') return false;
  return (
    'action' in value &&
    typeof value.action === 'string' &&
    'score' in value &&
    Number.isFinite(value.score) &&
    validOutcome(value) &&
    'routes' in value &&
    Array.isArray(value.routes) &&
    value.routes.every(Number.isFinite)
  );
}

export const quoridorSearch = companionSearch({
  name: 'quoridor-analysis',
  valid: (value): value is readonly QuoridorEvaluation[] =>
    Array.isArray(value) && value.every(valid),
  evaluate: (position) => evaluateQuoridor(decodeQuoridor(position)),
  reply: (position, strength) =>
    quoridorReplies(decodeQuoridor(position), strength),
  pick: pickQuoridorAction,
});
