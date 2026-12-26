import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { markWritten } from '@product/moderation-shared/user-written';
import type { ContentPages } from '@product/puzzle-draft-client/use-content-pages';
import { createSignal } from 'solid-js';

export const GAME_ID = 'garden';
export const PACK_ID = 'bundled:garden:plots:aaaaaaaa';

const [noRows] = createSignal<readonly never[]>([]);
const [noCount] = createSignal(0);
const [noMore] = createSignal(false);
const noMoreRows = (): void => undefined;
const noIds = {
  afterIds: noRows,
  limit: noCount,
  hasMore: noMore,
  more: noMoreRows,
};
export const noPages = {
  published: {
    cursors: noRows,
    documents: noRows,
    hasMore: noMore,
    more: noMoreRows,
  },
  owned: noIds,
  attempts: {
    cursors: noRows,
    limit: noCount,
    hasMore: noMore,
    more: noMoreRows,
  },
  drafts: noIds,
  positions: noIds,
} satisfies ContentPages;

export function revision(
  id: string,
  kind: 'pack' | 'puzzle',
  definition: string
) {
  return {
    id,
    document_id: id,
    owner_id: 'bundled',
    game_id: GAME_ID,
    kind,
    edition: 1,
    title: markWritten('puzzleTitle', id),
    description: markWritten('puzzleDescription', ''),
    difficulty: '',
    definition,
    rules_version: 1,
    deleted_at: null,
  } satisfies ContentRevision;
}

export const puzzleIds = Array.from(
  { length: 32 },
  (_, index) => `bundled:garden:plot-${index}:bbbbbbbb`
);
export const pack = revision(
  PACK_ID,
  'pack',
  JSON.stringify({
    items: puzzleIds.map((revisionId, index) => ({
      puzzleId: `bundled:garden:plot-${index}`,
      revisionId,
    })),
  })
);
