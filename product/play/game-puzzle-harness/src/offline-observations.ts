import { puzzleAvailabilityMessage } from '@product/game-puzzle-shared/attempt-availability';
import { readAttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import {
  readPuzzlePacksLibrary,
  workingContentDraft,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { contentClient } from './content-actions';
import type { ContentHarness } from './content-system';

export async function contentDraftAvailable(
  s: ContentHarness,
  clientId: string,
  title: string
): Promise<boolean> {
  const library = await readPuzzlePacksLibrary(contentClient(s, clientId).db);
  return [s.documents.get(title), s.editors.get(clientId)?.documentId].some(
    (id) => storedText(workingContentDraft(library, id ?? '')?.title) === title
  );
}

export function unavailableAttemptNotice(
  s: ContentHarness,
  clientId: string
): string | null {
  const result = s.lastResult.get(clientId);
  return result?.ok === false &&
    result.failures[0]?.code === 'PUZZLE_UNAVAILABLE'
    ? puzzleAvailabilityMessage(!s.offline.has(clientId))
    : null;
}

export async function completionRecordCount(
  s: ContentHarness,
  clientId: string
): Promise<number> {
  return (await readAttemptLibrary(contentClient(s, clientId).db)).completions
    .length;
}
