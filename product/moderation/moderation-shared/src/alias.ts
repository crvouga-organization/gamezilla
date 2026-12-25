import { obscenityCheck } from '@platform/text-safety-shared/obscenity-check';
import { containsBlockedTerm } from '@platform/word-filter-shared/match';
import {
  adjectives,
  animals,
  uniqueNamesGenerator,
} from 'unique-names-generator';

import {
  containsHateOrHarm,
  containsTargetedAbuse,
} from './hate-and-harm-check';

const numbers = Array.from({ length: 900 }, (_, i) => String(100 + i));
const MAX_ATTEMPTS = 8;
const aliasProfanity = obscenityCheck({ id: 'alias.profanity', version: 1 });

function aliasOnce(seed: string): string {
  return uniqueNamesGenerator({
    dictionaries: [adjectives, animals, numbers],
    length: 3,
    separator: ' ',
    style: 'capital',
    seed,
  });
}

export function moderationAlias(subjectId: string): string {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const candidate = aliasOnce(`${subjectId}:alias:${String(attempt)}`);
    const compact = candidate.replace(/ /g, '');
    if (
      !containsBlockedTerm(compact) &&
      !containsHateOrHarm(compact) &&
      !containsTargetedAbuse(compact) &&
      aliasProfanity.inspect(compact) === null
    ) {
      return candidate;
    }
  }
  return aliasOnce(`${subjectId}:alias`);
}
