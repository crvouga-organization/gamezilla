import { expect, test } from 'bun:test';
import { numberlinkImportedPacks } from '@libs/numberlink-shared-ts/numberlink-catalog';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';

const { rules, hint } = numberlinkPuzzleContent;
const LARGEST = numberlinkImportedPacks.filter((pack) =>
  /1[45]x1[45]$/.test(pack.id)
);

test('the two largest board packs are shipped', () => {
  expect(LARGEST.length).toBe(2);
});

test.each(
  LARGEST.flatMap((pack) =>
    pack.puzzles.map((puzzle) => [puzzle.id, puzzle.definition])
  )
)('the largest shipped board %s offers a first hint', (id, definition) => {
  const initial = rules.initial(definition);
  if (!initial.accepted) throw new Error(id);
  const action = hint?.(definition, initial.state) ?? null;
  expect(action).not.toBeNull();
  if (action === null) return;
  expect(rules.apply(definition, initial.state, action).accepted).toBe(true);
});
