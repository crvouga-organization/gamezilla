import { expect, test } from 'bun:test';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { packProgress } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { markWritten } from '@product/moderation-shared/user-written';

const edition = (
  id: string,
  kind: 'puzzle' | 'pack',
  definition = ''
): ContentRevision => ({
  id,
  document_id: `${id}-doc`,
  owner_id: 'alice',
  game_id: 'pile',
  kind,
  edition: 1,
  title: markWritten('puzzleTitle', id),
  description: markWritten('puzzleDescription', ''),
  difficulty: '',
  definition,
  rules_version: 1,
  deleted_at: null,
});

const attempt = (source: string, order: number): ContentAttempt => ({
  id: `attempt-${source}`,
  owner_id: 'bob',
  puzzle_id: `${source}-doc`,
  source_id: source,
  game_id: 'pile',
  mode: 'ordinary',
  pack_revision_id: 'pack',
  current_position_id: `position-${source}`,
  activity_order: order,
  rules_version: 1,
  deleted_at: null,
  updated_at: '2026-10-24T00:00:00.000Z',
});

const items = ['first', 'second', 'third'].map((id) => ({
  puzzleId: `${id}-doc`,
  revisionId: id,
}));
const content = {
  documents: [],
  drafts: [],
  revisions: [
    edition('pack', 'pack', JSON.stringify({ items })),
    ...items.map((item) => edition(item.revisionId, 'puzzle')),
  ],
};

// regression: pack-offer-skips-last-played-completed-puzzle
test('after the last puzzle played is completed, the first unfinished one is offered', () => {
  const play: AttemptLibrary = {
    attempts: [attempt('first', 1), attempt('third', 2), attempt('second', 3)],
    positions: [],
    completions: [
      {
        id: 'bob:second',
        owner_id: 'bob',
        puzzle_id: 'second-doc',
        puzzle_revision_id: 'second',
        attempt_id: 'attempt-second',
        position_id: 'position-second',
        statistics: '{}',
        deleted_at: null,
      },
    ],
  };
  expect(
    packProgress({ content, play, packRevisionId: 'pack' })?.next?.revisionId
  ).toBe('first');
});

test('progress prefers the latest attempt in this pack, falling back to another pack for an unplayed item', () => {
  const play = {
    attempts: [
      { ...attempt('first', 5), id: 'elsewhere', pack_revision_id: 'other' },
      { ...attempt('second', 4), id: 'fallback', pack_revision_id: 'other' },
      { ...attempt('first', 3), id: 'deleted', deleted_at: 'removed' },
      { ...attempt('first', 2), id: 'a' },
      { ...attempt('first', 2), id: 'b' },
    ],
    positions: [],
    completions: [],
  };
  const progress = packProgress({ content, play, packRevisionId: 'pack' });
  expect(progress?.items.map((item) => item.attemptId)).toEqual([
    'b',
    'fallback',
    null,
  ]);
  expect(progress?.next?.attemptId).toBe('b');
});
