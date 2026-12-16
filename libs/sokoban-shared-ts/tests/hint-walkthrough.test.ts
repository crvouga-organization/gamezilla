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

test('pressing hint again and again solves every hardest shipped board', () => {
  expect(DRY_DOCK?.puzzles.length).toBeGreaterThan(0);
  for (const puzzle of DRY_DOCK?.puzzles ?? [])
    expect({
      puzzle: puzzle.id,
      solved: hintedToTheEnd(puzzle.definition),
    }).toEqual({
      puzzle: puzzle.id,
      solved: true,
    });
});
