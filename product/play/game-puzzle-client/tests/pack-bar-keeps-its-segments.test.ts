import { expect, test } from 'bun:test';
import { progressOf } from '@product/game-puzzle-client/puzzle-packs-library-rows';
import { indexPacks } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { GAME_ID, pack, puzzleIds, revision } from './bundled-pack-fixture';

const [solved = '', opened = ''] = puzzleIds;

function segmentsWith(arrived: readonly string[]) {
  const index = indexPacks(
    {
      documents: [],
      drafts: [],
      revisions: [pack, ...arrived.map((id) => revision(id, 'puzzle', '{}'))],
    },
    {
      attempts: [
        {
          id: 'attempt',
          owner_id: 'player',
          game_id: GAME_ID,
          puzzle_id: 'bundled:garden:plot-1',
          source_id: opened,
          mode: 'ordinary',
          pack_revision_id: pack.id,
          current_position_id: 'position',
          activity_order: 1,
          rules_version: 1,
          updated_at: '',
          deleted_at: null,
        },
      ],
      completions: [
        {
          id: 'completion',
          owner_id: 'player',
          puzzle_id: 'bundled:garden:plot-0',
          puzzle_revision_id: solved,
          attempt_id: 'earlier',
          position_id: 'solved-position',
          statistics: '{}',
          deleted_at: null,
        },
      ],
      positions: [],
    }
  );
  return progressOf(index, pack, { resume: undefined })?.segments;
}

// regression: continue-bar-switches-from-solid-to-segmented
test('a pack draws the same segments before and after its puzzles arrive', () => {
  const settled = segmentsWith(puzzleIds);
  expect(settled?.slice(0, 3)).toEqual(['done', 'current', 'open']);
  expect(settled).toHaveLength(puzzleIds.length);
  expect(segmentsWith([])).toEqual(settled);
  // The first puzzle to arrive is not taken for the one to play next.
  expect(segmentsWith(puzzleIds.slice(5, 9))).toEqual(settled);
});
