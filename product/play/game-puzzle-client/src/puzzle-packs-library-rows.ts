import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import {
  type AttemptLibrary,
  projectAttemptPosition,
} from '@product/game-puzzle-shared/attempt-library';
import { BUNDLED_OWNER_ID } from '@product/game-puzzle-shared/bundled-content';
import type {
  ContentKind,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import {
  indexedPackProgress,
  type PackIndex,
  packDefinition,
} from '@product/game-puzzle-shared/puzzle-pack-progress';
import {
  discoverContent,
  type PuzzlePacksLibrary,
  workingContentDraft,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import type { ContentText } from '@product/moderation-client/use-content-text';
import { byContentId } from '@product/puzzle-draft-client/use-content-pages';
import { packSegments } from './puzzle-packs';
import type {
  PuzzlePacksLibraryAttempt,
  PuzzlePacksLibraryDraft,
} from './puzzle-packs-home-screen-view';

function previewRevision(
  content: PuzzlePacksLibrary,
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
  content: PuzzlePacksLibrary,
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
        started: index.byPack.has(edition.id),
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

/** Built-in packs carry grades on their puzzles. A partial pack cannot establish a grade. */
function editionDifficulty(edition: ContentRevision, revisions: PackIndex['revisions']) {
  if (edition.kind !== 'pack' || edition.difficulty || edition.owner_id !== BUNDLED_OWNER_ID)
    return edition.difficulty;
  let grade: string | undefined;
  for (const item of packDefinition(edition)?.items ?? []) {
    const puzzle = item.revisionId && revisions.get(item.revisionId);
    if (!puzzle || !puzzle.difficulty || (grade && grade !== puzzle.difficulty)) return '';
    grade = puzzle.difficulty;
  }
  return grade ?? '';
}

export function editionCard(
  content: PuzzlePacksLibrary,
  revisions: PackIndex['revisions'],
  edition: ContentRevision,
  text: ContentText
) {
  let preview: { value: string | undefined } | undefined;
  return {
    ...edition,
    title: text.title(edition),
    description: text.description(edition),
    difficulty: editionDifficulty(edition, revisions),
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
  game: PuzzlePacks;
  content: PuzzlePacksLibrary;
  play: AttemptLibrary;
  index: PackIndex;
  limit: number;
  mode: 'ordinary' | 'playtest';
  text: ContentText;
}): readonly PuzzlePacksLibraryAttempt[] {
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
  content: PuzzlePacksLibrary,
  ownerId: string,
  limit: number,
  text: ContentText
): readonly PuzzlePacksLibraryDraft[] {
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
  content: PuzzlePacksLibrary,
  page: {
    readonly gameId: string;
    readonly documents: PuzzlePacksLibrary['documents'];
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
