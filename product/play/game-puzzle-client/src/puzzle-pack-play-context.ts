import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import type { PuzzlePackPlayContext } from '@product/puzzle-draft-client/puzzle-packs-client';

export function puzzlePackPlayContext(
  attempt: Pick<ContentAttempt, 'mode' | 'pack_revision_id'>
): PuzzlePackPlayContext {
  if (attempt.mode === 'playtest')
    return { kind: 'playtest', shellOffersWayOn: true };
  if (attempt.pack_revision_id !== null)
    return { kind: 'pack', shellOffersWayOn: true };
  return { kind: 'standalone', shellOffersWayOn: false };
}
