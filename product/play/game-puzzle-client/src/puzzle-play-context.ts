import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import type { PuzzlePlayContext } from '@product/puzzle-draft-client/puzzle-content-client';

export function puzzlePlayContext(
  attempt: Pick<ContentAttempt, 'mode' | 'pack_revision_id'>
): PuzzlePlayContext {
  if (attempt.mode === 'playtest')
    return { kind: 'playtest', shellOffersWayOn: true };
  if (attempt.pack_revision_id !== null)
    return { kind: 'pack', shellOffersWayOn: true };
  return { kind: 'single', shellOffersWayOn: false };
}
