import { currentAttemptState } from '@product/game-puzzle-shared/attempt-history';
import {
  type AttemptLibrary,
  readAttemptLibrary,
} from '@product/game-puzzle-shared/attempt-library';
import { decodeAttemptHistory } from '@product/game-puzzle-shared/attempt-types';
import { isBundledContent } from '@product/game-puzzle-shared/bundled-content';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import { packProgress } from '@product/game-puzzle-shared/puzzle-pack-progress';
import {
  discoverContent,
  type PuzzlePacksLibrary,
  readPuzzlePacksLibrary,
  workingContentDraft,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { contentClient } from './content-actions';
import type { ContentHarness } from './content-system';

export async function contentOnDevice(
  s: ContentHarness,
  clientId: string
): Promise<PuzzlePacksLibrary> {
  return readPuzzlePacksLibrary(contentClient(s, clientId).db);
}

export function playOnDevice(
  s: ContentHarness,
  clientId: string
): Promise<AttemptLibrary> {
  return readAttemptLibrary(contentClient(s, clientId).db);
}

export async function workingDefinitionOnDevice(
  s: ContentHarness,
  clientId: string,
  documentId: string
): Promise<string | null> {
  return (
    workingContentDraft(await contentOnDevice(s, clientId), documentId)
      ?.definition ?? null
  );
}

export async function discoveredOnDevice(
  s: ContentHarness,
  clientId: string
): Promise<readonly ContentRevision[]> {
  return discoverContent(await contentOnDevice(s, clientId), s.game.id);
}

export async function attemptOnDevice(
  s: ContentHarness,
  clientId: string,
  attemptId: string
): Promise<{
  readonly definition: string;
  readonly positionId: string;
  readonly state: string;
} | null> {
  const play = await playOnDevice(s, clientId);
  const attempt = play.attempts.find((entry) => entry.id === attemptId);
  const saved = play.positions.find(
    (entry) => entry.id === attempt?.current_position_id
  );
  const library = await contentOnDevice(s, clientId);
  const source =
    attempt?.mode === 'playtest'
      ? library.drafts.find((draft) => draft.id === attempt.source_id)
      : library.revisions.find((edition) => edition.id === attempt?.source_id);
  const history = decodeAttemptHistory(saved?.history ?? '');
  if (saved === undefined || source === undefined || history === null)
    return null;
  return {
    definition: source.definition,
    positionId: saved.id,
    state: currentAttemptState(history),
  };
}

export async function packProgressOnDevice(
  s: ContentHarness,
  clientId: string,
  packTitle: string
) {
  const content = await contentOnDevice(s, clientId);
  const pack = content.revisions.find(
    (edition) =>
      edition.kind === 'pack' && storedText(edition.title) === packTitle
  );
  return pack === undefined
    ? null
    : packProgress({
        content,
        play: await playOnDevice(s, clientId),
        packRevisionId: pack.id,
      });
}

export async function shippedEditions(s: ContentHarness, clientId: string) {
  const library = await contentOnDevice(s, clientId);
  return {
    documents: library.documents.filter((doc) => isBundledContent(doc.id)),
    revisions: library.revisions.filter((rev) =>
      isBundledContent(rev.document_id)
    ),
  };
}

export async function packCompletionsOnDevice(
  s: ContentHarness,
  clientId: string,
  packTitle: string
): Promise<readonly boolean[]> {
  const library = await contentOnDevice(s, clientId);
  const pack = library.revisions.find(
    (edition) =>
      edition.kind === 'pack' && storedText(edition.title) === packTitle
  );
  const items = decodePackDefinition(pack?.definition ?? '')?.items ?? [];
  const done = new Set<string | null>(
    (await playOnDevice(s, clientId)).completions.map(
      (completion) => completion.puzzle_revision_id
    )
  );
  return items.map((item) => done.has(item.revisionId));
}
