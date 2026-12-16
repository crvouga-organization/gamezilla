import { beforeAll, expect, test } from 'bun:test';
import { wordTilesGameShared } from '@libs/word-tiles-shared-ts/word-tiles-game';
import {
  decodePuzzle,
  wordTilesPuzzleContent,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { wordTilesSeedPacks } from '@libs/word-tiles-shared-ts/word-tiles-seed-packs';
import { WORD_TILES_STARTER } from '@libs/word-tiles-shared-ts/word-tiles-starter';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  assertBundledPuzzleQuality,
  evaluateBundledPuzzleQuality,
} from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';
import {
  assertPuzzleContent,
  type BundledPuzzle,
  type BundledPuzzlePack,
  replayPuzzleEvidence,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import { lexicon } from './word-tiles-fixtures';

const DIFFICULTY_RANK: ReadonlyMap<string, number> = new Map([
  ['Beginner', 0],
  ['Easy', 1],
  ['Medium', 2],
  ['Hard', 3],
  ['Expert', 4],
]);

function difficultyRank(difficulty: string): number {
  return DIFFICULTY_RANK.get(difficulty) ?? -1;
}

function checkPuzzleWitness(puzzle: BundledPuzzle): string | null {
  const replay = replayPuzzleEvidence(
    wordTilesPuzzleContent.rules,
    puzzle.definition,
    puzzle.witness
  );
  if (
    !replay.valid ||
    !wordTilesPuzzleContent.rules.complete(
      puzzle.definition,
      replay.evidence.state
    )
  )
    return `${puzzle.id}: witness does not solve puzzle`;
  const pub = wordTilesPuzzleContent.validatePublication?.(
    puzzle.definition,
    replay.evidence
  );
  return pub?.valid ? null : `${puzzle.id}: validatePublication failed`;
}

function validatePackPuzzles(
  pack: BundledPuzzlePack,
  seenDefinitions: Set<string>
): string[] {
  const problems: string[] = [];
  let prevTarget = 0;
  for (const puzzle of pack.puzzles) {
    const decoded = decodePuzzle(puzzle.definition);
    if (!decoded.valid) {
      problems.push(`${puzzle.id}: ${decoded.issues[0]?.message ?? 'invalid'}`);
      continue;
    }
    if (seenDefinitions.has(puzzle.definition))
      problems.push(`${puzzle.id}: duplicate definition`);
    seenDefinitions.add(puzzle.definition);

    const witnessIssue = checkPuzzleWitness(puzzle);
    if (witnessIssue !== null) problems.push(witnessIssue);

    if (decoded.value.target < prevTarget) {
      problems.push(
        `${puzzle.id}: target ${decoded.value.target} decreased below ${prevTarget}`
      );
    }
    prevTarget = decoded.value.target;
  }
  return problems;
}

beforeAll(async () => {
  await lexicon();
});

test('all 10 Word Tiles packs (120 puzzles) and starter pack pass validation, replay, and monotonic ordering', () => {
  expect(() =>
    assertPuzzleContent(
      'word-tiles',
      wordTilesPuzzleContent,
      wordTilesSeedPacks
    )
  ).not.toThrow();

  expect(wordTilesSeedPacks).toHaveLength(10);
  const allPackPuzzles = wordTilesSeedPacks.flatMap((pack) => pack.puzzles);
  expect(allPackPuzzles).toHaveLength(120);

  const packRanks = wordTilesSeedPacks.map((pack) =>
    difficultyRank(present(pack.puzzles[0], 'pack.puzzles[0]').difficulty)
  );
  expect(packRanks).toEqual(packRanks.toSorted((a, b) => a - b));
  expect(packRanks[0]).toBe(0);
  expect(packRanks.at(-1)).toBe(DIFFICULTY_RANK.size - 1);

  const seenDefinitions = new Set<string>();
  const problems = wordTilesSeedPacks.flatMap((pack) =>
    validatePackPuzzles(pack, seenDefinitions)
  );

  const starterRanks = WORD_TILES_STARTER.puzzles.map((puzzle) =>
    difficultyRank(puzzle.difficulty)
  );
  expect(starterRanks).toEqual(starterRanks.toSorted((a, b) => a - b));
  expect(problems).toEqual([]);

  const qualityContent = present(
    wordTilesGameShared.puzzleContent,
    'wordTilesGameShared.puzzleContent'
  );
  assertBundledPuzzleQuality('word-tiles', qualityContent, wordTilesSeedPacks);
  expect(
    evaluateBundledPuzzleQuality('word-tiles', qualityContent, [
      WORD_TILES_STARTER,
    ])
  ).toEqual([]);
});
