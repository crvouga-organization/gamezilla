import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import type {
  ContentDocument,
  ContentDraft,
  ContentKind,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import { COUNTING, COUNTING_CONTENT } from './content-story-counting.example';
import { STORY_ME } from './content-story-engine.example';

const shipped = (id: string, title: string, targets: readonly number[]) => ({
  id,
  title,
  description: 'Count to each target exactly.',
  puzzles: targets.map((target) => ({
    id: `${id}-${target}`,
    title: `Count to ${target}`,
    description: 'One or two steps at a time.',
    difficulty: target < 7 ? 'Easy' : 'Medium',
    definition: `target:${target}`,
    witness: [],
  })),
});

const SHIPPED = builtInEditions(COUNTING, COUNTING_CONTENT, [
  shipped('first-counts', 'First counts', [5, 7, 9]),
  shipped('long-counts', 'Long counts', [11, 13]),
]);

export function shippedEdition(title: string): ContentRevision {
  const found = SHIPPED.revisions.find(
    (row) => storedText(row.title) === title
  );
  if (found === undefined) throw new Error(`No shipped edition ${title}`);
  return found;
}

const OTHER_AUTHOR = '0b000000-0000-4000-8000-00000000000b';

export function published(
  id: string,
  title: string,
  definition: string,
  over: { readonly kind?: ContentKind; readonly owner?: string } = {}
): { document: ContentDocument; revision: ContentRevision } {
  const { kind = 'puzzle', owner = OTHER_AUTHOR } = over;
  return {
    document: {
      id,
      owner_id: owner,
      game_id: COUNTING,
      kind,
      working_draft_id: null,
      published_revision_id: `${id}-edition`,
      publication_count: 1,
      status: 'published',
      published_at: '2023-11-10T09:00:00.000Z',
      deleted_at: null,
    },
    revision: {
      id: `${id}-edition`,
      document_id: id,
      owner_id: owner,
      game_id: COUNTING,
      kind,
      edition: 1,
      title: markWritten('puzzleTitle', title),
      description: markWritten('puzzleDescription', ''),
      difficulty: kind === 'pack' ? '' : 'Easy',
      definition,
      rules_version: 1,
      deleted_at: null,
    },
  };
}

export const draftDocument = (
  id: string,
  kind: ContentKind,
  working: string
): ContentDocument => ({
  id,
  owner_id: STORY_ME,
  game_id: COUNTING,
  kind,
  working_draft_id: working,
  published_revision_id: null,
  publication_count: 0,
  status: 'draft',
  published_at: null,
  deleted_at: null,
});

export const draftCopy = (
  documentId: string,
  id: string,
  title: string,
  definition: string
): ContentDraft => ({
  id,
  document_id: documentId,
  owner_id: STORY_ME,
  parent_id: null,
  title: markWritten('puzzleTitle', title),
  description: markWritten('puzzleDescription', ''),
  difficulty: '',
  definition,
  conflicted: false,
  validation_status: 'unchecked',
  validation_issues: '[]',
  validation_solution: null,
  deleted_at: null,
});

export const packDefinition = (
  puzzles: readonly { readonly document: ContentDocument }[]
): string =>
  JSON.stringify({
    items: puzzles.map(({ document }) => ({
      puzzleId: document.id,
      revisionId: document.published_revision_id,
    })),
  });

export function countingLibrary(
  more: readonly ReturnType<typeof published>[] = [],
  own: Pick<PuzzlePacksLibrary, 'documents' | 'drafts'> = {
    documents: [],
    drafts: [],
  }
): PuzzlePacksLibrary {
  return {
    documents: [
      ...own.documents,
      ...more.map((entry) => entry.document),
      ...SHIPPED.documents,
    ],
    drafts: own.drafts,
    revisions: [...more.map((entry) => entry.revision), ...SHIPPED.revisions],
  };
}
