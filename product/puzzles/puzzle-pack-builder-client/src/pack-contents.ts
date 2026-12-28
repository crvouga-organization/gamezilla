import type {
  ContentDocument,
  ContentDraft,
  ContentRevision,
  PackDefinition,
} from '@product/game-puzzle-shared/content-types';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import type { PackGap } from '@product/puzzle-publication-client/content-publication-steps';

export type PackPuzzle = {
  readonly id: string;
  readonly document: ContentDocument | undefined;
  readonly source: ContentDraft | ContentRevision | undefined;
  readonly earlier: boolean;
};

export type PackContents = {
  readonly puzzles: readonly PackPuzzle[];
  readonly gap: PackGap | null;
};

function puzzleSource(id: string, row: PackPuzzle['source']) {
  if (row?.document_id !== id || row.deleted_at !== null) return undefined;
  if ('kind' in row && row.kind !== 'puzzle') return undefined;
  return row;
}

export function packContents(
  pack: PackDefinition | null,
  library: PuzzlePacksLibrary
): PackContents {
  if (!pack) return { puzzles: [], gap: 'unreadable' };
  if (!pack.items.length) return { puzzles: [], gap: 'empty' };
  const documents = new Map(library.documents.map((doc) => [doc.id, doc]));
  const revisions = new Map(library.revisions.map((row) => [row.id, row]));
  const drafts = new Map(library.drafts.map((row) => [row.id, row]));
  const puzzles = pack.items.map(({ puzzleId: id, revisionId }): PackPuzzle => {
    const doc = documents.get(id);
    const document =
      doc?.deleted_at === null && doc.kind === 'puzzle' ? doc : undefined;
    const selected = revisionId ?? document?.published_revision_id;
    const row = selected
      ? revisions.get(selected)
      : document?.working_draft_id && document.status === 'draft'
        ? drafts.get(document.working_draft_id)
        : undefined;
    return {
      id,
      document,
      source: puzzleSource(id, row),
      earlier:
        document?.status === 'published' &&
        selected !== document.published_revision_id,
    };
  });
  return {
    puzzles,
    gap: puzzles.some(({ document }) => document?.status === 'withdrawn')
      ? 'withdrawn'
      : null,
  };
}
