import { expect, test } from 'bun:test';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { sokobanSeedPacks } from '@libs/sokoban-shared-ts/sokoban-seed-packs';

const { rules, hint } = sokobanPuzzleContent;
const MOVE_LIMIT = 2_000;
const DRY_DOCK = sokobanSeedPacks.find(
  (pack) => pack.id === 'sokoban-dry-dock'
);

function hintedToTheEnd(definition: string): boolean {
  const initial = rules.initial(definition);
  if (!initial.accepted) return false;
  let state = initial.state;
  for (let move = 0; move < MOVE_LIMIT; move++) {
    if (rules.complete(definition, state)) return true;
    const action = hint?.(definition, state) ?? null;
    if (action === null) return false;
    const next = rules.apply(definition, state, action);
    if (!next.accepted) return false;
    state = next.state;
  }
  return rules.complete(definition, state);
}

const HARDEST = DRY_DOCK?.puzzles ?? [];

test('the hardest shipped pack has boards to hint through', () => {
  expect(HARDEST.length).toBeGreaterThan(0);
});

test.each(HARDEST.map((puzzle) => [puzzle.id, puzzle.definition]))(
  'pressing hint again and again solves the hardest shipped board %s',
  (_id, definition) => {
    expect(hintedToTheEnd(definition)).toBe(true);
  }
);
