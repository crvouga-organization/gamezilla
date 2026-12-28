import { expect, test } from 'bun:test';
import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import type { ContentDraft } from '@product/game-puzzle-shared/content-types';
import { packContents } from '../src/pack-contents';

const source = builtInEditions('count', { rulesVersion: 1 }, [
  {
    id: 'pack',
    title: 'Counts',
    description: '',
    puzzles: [
      {
        id: 'five',
        title: 'Count to five',
        description: '',
        difficulty: 'Easy',
        definition: 'target:5',
        witness: [],
      },
    ],
  },
]);
const first = source.revisions[1];
const puzzle = source.documents[1];
if (!first || !puzzle) throw new Error('Expected a published puzzle');
const latest = { ...first, id: 'new', definition: 'target:8', edition: 2 };
const working: ContentDraft = {
  ...latest,
  id: 'draft',
  definition: 'target:10',
  conflicted: false,
  parent_id: latest.id,
  validation_status: 'invalid',
  validation_issues: '[]',
  validation_solution: null,
};
const current = {
  ...puzzle,
  working_draft_id: working.id,
  published_revision_id: latest.id,
};
const library = {
  documents: [current],
  revisions: [first, latest],
  drafts: [working],
};
const chosen = { puzzleId: puzzle.id, revisionId: first.id };
const linked = { ...chosen, revisionId: null };
const pack = { items: [chosen] };

test('the editor and preview use the edition chosen when adding the puzzle', () => {
  const { puzzles, gap } = packContents(pack, library);
  expect(gap).toBeNull();
  expect(puzzles[0]?.source).toBe(first);
  expect(puzzles[0]?.earlier).toBe(true);
});

test('a missing edition never silently becomes another edition or a private draft', () => {
  for (const revisions of [
    [latest],
    [{ ...first, document_id: 'different' }],
    [{ ...first, deleted_at: 'removed' }],
  ]) {
    const { puzzles } = packContents(pack, { ...library, revisions });
    expect(puzzles[0]?.source).toBeUndefined();
  }
});

test('a new puzzle previews its working draft until it is published', () => {
  const draft = {
    ...current,
    status: 'draft',
    published_revision_id: null,
  } as const;
  const waiting = { items: [linked] };
  const privatePack = packContents(waiting, { ...library, documents: [draft] });
  expect(privatePack.puzzles[0]?.source).toBe(working);
  expect(packContents(waiting, library).puzzles[0]?.source).toBe(latest);
});

test('a withdrawn puzzle needs attention in the pack, even with a saved edition', () => {
  const withdrawn = { ...current, status: 'withdrawn' } as const;
  const content = packContents(pack, { ...library, documents: [withdrawn] });
  expect(content.gap).toBe('withdrawn');
  expect(content.puzzles[0]?.source).toBe(first);
  expect(packContents(pack, { ...library, documents: [] }).gap).toBeNull();
  expect(packContents(null, library).gap).toBe('unreadable');
  expect(packContents({ items: [] }, library).gap).toBe('empty');
});
