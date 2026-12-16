import { expect, test } from 'bun:test';
import {
  analyzeSokobanSolution,
  sokobanSolutionWins,
} from '@libs/sokoban-shared-ts/boxoban-import';
import {
  cropSokobanWalls,
  validateSokobanDefinition,
} from '@libs/sokoban-shared-ts/sokoban-definition';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { sokobanSymmetryKey } from '@libs/sokoban-shared-ts/sokoban-rows';
import { sokobanSeedPacks } from '@libs/sokoban-shared-ts/sokoban-seed-packs';
import { sokobanStarterPack } from '@libs/sokoban-shared-ts/sokoban-starter-pack';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertBundledPuzzleQuality } from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';

const DIFFICULTY_RANK: ReadonlyMap<string, number> = new Map([
  ['Beginner', 0],
  ['Easy', 1],
  ['Medium', 2],
  ['Hard', 3],
  ['Expert', 4],
  ['Master', 5],
]);

type SokobanPuzzle = (typeof sokobanSeedPacks)[number]['puzzles'][number];

function isCroppedTightly(
  board: NonNullable<ReturnType<typeof cropSokobanWalls>>
): boolean {
  const cropped = cropSokobanWalls(board);
  return (
    cropped !== null &&
    cropped.width === board.width &&
    cropped.height === board.height &&
    cropped.squares.every((sq, idx) => sq === board.squares[idx])
  );
}

function checkTightSolution(
  puzzle: SokobanPuzzle,
  board: NonNullable<ReturnType<typeof cropSokobanWalls>>,
  unusedLimit: number
): { readonly error?: string; readonly pushes: number } {
  const moves = puzzle.witness.join('');
  if (!sokobanSolutionWins(puzzle.definition, moves))
    return { error: `${puzzle.id}: witness does not win`, pushes: -1 };
  const info = analyzeSokobanSolution(board, moves);
  if (!info.valid)
    return { error: `${puzzle.id}: invalid witness replay`, pushes: -1 };
  if (!info.allCratesMoved)
    return {
      error: `${puzzle.id}: static crate never moved`,
      pushes: info.pushes,
    };
  if (info.unvisitedDeadAlcoves > 0) {
    return {
      error: `${puzzle.id}: ${info.unvisitedDeadAlcoves} unvisited dead alcove(s)`,
      pushes: info.pushes,
    };
  }
  if (info.unusedRatio > unusedLimit) {
    return {
      error: `${puzzle.id}: unused floor ratio ${info.unusedRatio.toFixed(3)} > ${unusedLimit}`,
      pushes: info.pushes,
    };
  }
  return { pushes: info.pushes };
}

function recordSymmetryDuplicate(
  seenSymmetry: Map<string, string>,
  board: NonNullable<ReturnType<typeof cropSokobanWalls>>,
  puzzleId: string,
  problems: string[]
): void {
  const key = sokobanSymmetryKey(board);
  const earlier = seenSymmetry.get(key);
  if (earlier !== undefined)
    problems.push(`${puzzleId}: symmetry duplicate of ${earlier}`);
  else seenSymmetry.set(key, puzzleId);
}

function validatePackPuzzle(
  puzzle: SokobanPuzzle,
  context: {
    readonly packIndex: number;
    readonly unusedLimit: number;
    readonly prevPushes: number;
  },
  seenSymmetry: Map<string, string>,
  problems: string[]
): number {
  const parsed = validateSokobanDefinition(puzzle.definition);
  if (!parsed.valid) {
    problems.push(`${puzzle.id}: invalid definition`);
    return context.prevPushes;
  }
  const board = parsed.value;
  if (!isCroppedTightly(board))
    problems.push(`${puzzle.id}: unreachable floor or redundant outer wall`);

  const sol = checkTightSolution(puzzle, board, context.unusedLimit);
  if (sol.error !== undefined) problems.push(sol.error);
  recordSymmetryDuplicate(seenSymmetry, board, puzzle.id, problems);

  if (sol.pushes < 0) return context.prevPushes;
  if (context.packIndex > 0 && sol.pushes < context.prevPushes) {
    problems.push(
      `${puzzle.id}: pushes ${sol.pushes} decreased below previous ${context.prevPushes}`
    );
  }
  return sol.pushes;
}

function validateSokobanPack(
  pack: (typeof sokobanSeedPacks)[number],
  packIndex: number,
  seenSymmetry: Map<string, string>
): string[] {
  const problems: string[] = [];
  const unusedLimit = packIndex === 0 ? 0.18 : 0.1;
  let prevPushes = -1;
  for (const puzzle of pack.puzzles) {
    prevPushes = validatePackPuzzle(
      puzzle,
      { packIndex, unusedLimit, prevPushes },
      seenSymmetry,
      problems
    );
  }
  return problems;
}

test('all 1,092 shipped Sokoban puzzles are tight, deduplicated, and ordered cleanly', () => {
  expect(sokobanSeedPacks[0]).toBe(sokobanStarterPack);
  const allPuzzles = sokobanSeedPacks.flatMap((pack) => pack.puzzles);
  expect(allPuzzles).toHaveLength(1092);

  const packRanks = sokobanSeedPacks.map(
    (pack) =>
      DIFFICULTY_RANK.get(
        present(pack.puzzles[0], 'pack.puzzles[0]').difficulty
      ) ?? -1
  );
  expect(packRanks).toEqual(packRanks.toSorted((a, b) => a - b));

  const seenSymmetry = new Map<string, string>();
  const problems = sokobanSeedPacks.flatMap((pack, packIndex) =>
    validateSokobanPack(pack, packIndex, seenSymmetry)
  );

  expect(problems).toEqual([]);
  assertBundledPuzzleQuality('sokoban', sokobanPuzzleContent, sokobanSeedPacks);
});
