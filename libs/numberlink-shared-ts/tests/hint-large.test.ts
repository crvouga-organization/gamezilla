import { expect, test } from 'bun:test';
import { numberlinkImportedPacks } from '@libs/numberlink-shared-ts/numberlink-catalog';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';

const { rules, hint } = numberlinkPuzzleContent;
const LARGEST = numberlinkImportedPacks.filter((pack) =>
  /1[45]x1[45]$/.test(pack.id)
);

test('the largest shipped boards always offer a first hint', () => {
  expect(LARGEST.length).toBe(2);
  for (const pack of LARGEST)
    for (const puzzle of pack.puzzles) {
      const initial = rules.initial(puzzle.definition);
      if (!initial.accepted) throw new Error(puzzle.id);
      const action = hint?.(puzzle.definition, initial.state) ?? null;
      expect({ puzzle: puzzle.id, hinted: action !== null }).toEqual({
        puzzle: puzzle.id,
        hinted: true,
      });
      if (action === null) continue;
      expect(
        rules.apply(puzzle.definition, initial.state, action).accepted
      ).toBe(true);
    }
});
