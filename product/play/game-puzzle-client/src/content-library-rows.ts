import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import {
  type AttemptLibrary,
  projectAttemptPosition,
} from '@product/game-puzzle-shared/attempt-library';
import {
  type ContentLibrary,
  discoverContent,
  workingContentDraft,
} from '@product/game-puzzle-shared/content-library';
import { decodePackDefinition } from '@product/game-puzzle-shared/content-pack';
import type {
  ContentKind,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import {
  indexedPackProgress,
  type PackIndex,
  packDefinition,
} from '@product/game-puzzle-shared/pack-progress';
import type { ContentText } from '@product/moderation-client/use-content-text';
import { byContentId } from '@product/puzzle-draft-client/use-content-pages';
import { packSegments } from './content-packs';
import type {
  ContentLibraryAttempt,
  ContentLibraryDraft,
} from './puzzle-packs-home-screen-view';

function previewRevision(
  content: ContentLibrary,
  id: string | null,
  revisions?: PackIndex['revisions']
) {
  if (id === null) return;
  return revisions
    ? revisions.get(id)
    : content.revisions.find((entry) => entry.id === id);
}

function previewItems(source: string | ContentRevision) {
  const definition =
    typeof source === 'string'
      ? decodePackDefinition(source)
      : packDefinition(source);
  return definition?.items ?? [];
}

function previewOf(
  content: ContentLibrary,
  kind: ContentKind,
  source: string | ContentRevision,
  revisions?: PackIndex['revisions']
): string | undefined {
  if (kind === 'puzzle')
    return (
      (typeof source === 'string' ? source : source.definition) || undefined
    );
  for (const item of previewItems(source)) {
    const revision = previewRevision(content, item.revisionId, revisions);
    if (revision !== undefined) return revision.definition || undefined;
    const draft = workingContentDraft(content, item.puzzleId);
    if (draft !== null) return draft.definition || undefined;
  }
  return undefined;
}

export function progressOf(
  index: PackIndex,
  edition: Pick<ContentRevision, 'id' | 'kind'>,
  sequence?: { resume: ContentRevision | undefined }
) {
  if (edition.kind !== 'pack') return undefined;
  const progress = indexedPackProgress(index, edition.id);
  return progress === null
    ? undefined
    : {
        completed: progress.completedCount,
        total: progress.total,
        segments:
          sequence &&
          packSegments({
            ...progress,
            next: sequence.resume
              ? { revisionId: sequence.resume.id }
              : progress.next,
          }),
      };
}

export function editionCard(
  content: ContentLibrary,
  revisions: PackIndex['revisions'],
  edition: ContentRevision,
  text: ContentText
) {
  let preview: { value: string | undefined } | undefined;
  return {
    ...edition,
    title: text.title(edition),
    description: text.description(edition),
    preview: () =>
      (preview ??= {
        value: previewOf(content, edition.kind, edition, revisions),
      }).value,
  };
}

function packOf(
  args: { index: PackIndex; text: ContentText },
  packRevisionId: string | null
) {
  if (packRevisionId === null) return undefined;
  const pack = args.index.revisions.get(packRevisionId);
  if (!pack) return undefined;
  const progress = progressOf(args.index, pack);
  return progress && { title: args.text.title(pack), ...progress };
}

export function savedAttempts(args: {
  game: PuzzleContent;
  content: ContentLibrary;
  play: AttemptLibrary;
  index: PackIndex;
  limit: number;
  mode: 'ordinary' | 'playtest';
  text: ContentText;
}): readonly ContentLibraryAttempt[] {
  const { positions, revisions, completed } = args.index;
  return args.play.attempts
    .slice(0, args.limit)
    .filter((attempt) => attempt.mode === args.mode)
    .map((attempt) => {
      const source =
        args.mode === 'ordinary'
          ? revisions.get(attempt.source_id)
          : args.content.drafts.find((entry) => entry.id === attempt.source_id);
      const position = positions.get(attempt.current_position_id);
      const current =
        args.mode === 'ordinary' &&
        position?.attempt_id === attempt.id &&
        source &&
        attempt.rules_version === args.game.rulesVersion
          ? projectAttemptPosition({
              position,
              definition: source.definition,
              game: args.game,
            })
          : null;
      return {
        id: attempt.id,
        title: args.text.title(source),
        preview: source?.definition,
        difficulty: source?.difficulty,
        pack: packOf(args, attempt.pack_revision_id),
        completed:
          args.mode === 'ordinary' &&
          (current?.complete ??
            completed.get(attempt.source_id)?.attempt_id === attempt.id),
      };
    });
}

export function ownedDrafts(
  content: ContentLibrary,
  ownerId: string,
  limit: number,
  text: ContentText
): readonly ContentLibraryDraft[] {
  return content.documents
    .filter((doc) => doc.owner_id === ownerId)
    .toSorted(byContentId)
    .slice(0, limit)
    .filter((doc) => doc.deleted_at === null)
    .map((doc) => {
      const draft = workingContentDraft(content, doc.id);
      return {
        id: doc.id,
        kind: doc.kind,
        title: text.title(draft ?? undefined),
        status: doc.status,
        preview: previewOf(content, doc.kind, draft?.definition ?? ''),
      };
    });
}

export function publishedEditions(
  content: ContentLibrary,
  page: {
    readonly gameId: string;
    readonly documents: ContentLibrary['documents'];
  }
) {
  const documents = page.documents;
  const editions = discoverContent({ ...content, documents }, page.gameId);
  const rank = new Map(
    documents.map((doc, index) => [doc.published_revision_id, index])
  );
  return editions.toSorted(
    (a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
  );
}
