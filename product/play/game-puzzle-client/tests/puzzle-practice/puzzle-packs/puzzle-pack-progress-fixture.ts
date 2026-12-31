import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { markWritten } from '@product/moderation-shared/user-written';
import type { PuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';

export function unused(): never {
  throw new Error('Unexpected fixture access');
}

export const attempt: ContentAttempt = {
  id: 'solved-attempt',
  owner_id: 'player',
  game_id: 'counting',
  puzzle_id: 'first',
  source_id: 'first-edition',
  mode: 'ordinary',
  pack_revision_id: 'pack-edition',
  current_position_id: 'solved-position',
  activity_order: 1,
  rules_version: 1,
  updated_at: '',
  deleted_at: null,
};

function revision(
  documentId: string,
  kind: ContentRevision['kind'],
  definition: string
): ContentRevision {
  return {
    id: `${documentId}-edition`,
    document_id: documentId,
    owner_id: 'publisher',
    game_id: attempt.game_id,
    kind,
    edition: 1,
    title: markWritten('puzzleTitle', documentId),
    description: markWritten('puzzleDescription', ''),
    difficulty: '',
    definition,
    rules_version: 1,
    deleted_at: null,
  };
}

export const first = revision('first', 'puzzle', '{}');
export const next = revision('next', 'puzzle', '{}');
export const pack = revision(
  'pack',
  'pack',
  JSON.stringify({
    items: [first, next].map((item) => ({
      puzzleId: item.document_id,
      revisionId: item.id,
    })),
  })
);

export const library: PuzzlePacksLibraryState = {
  content: () => ({
    documents: [],
    drafts: [],
    revisions: [pack, first, next],
  }),
  play: () => ({ attempts: [attempt], completions: [], positions: [] }),
  isLoading: unused,
  isFetching: unused,
  get pages() {
    return unused();
  },
};
