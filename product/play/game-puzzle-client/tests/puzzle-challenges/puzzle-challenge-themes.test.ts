import { expect, test } from 'bun:test';
import type { PuzzleChallengeEntry } from '@product/game-puzzle-client/puzzle-challenge';
import {
  indexPuzzleChallengeEntries,
  missedReferences,
} from '@product/game-puzzle-client/puzzle-challenge-misses';
import { recurringThemes } from '@product/game-puzzle-client/puzzle-challenge-themes';
import type { PuzzleChallengeRun } from '@product/game-puzzle-client/use-puzzle-challenge-history';

function puzzle(id: string, ...themes: string[]): PuzzleChallengeEntry {
  return {
    id,
    start: id,
    position: id + '-open',
    line: ['open', 'solution'],
    idx: 1,
    solverSide: 'white',
    themes,
  };
}

function sprint(
  at: number,
  ...puzzles: PuzzleChallengeEntry[]
): PuzzleChallengeRun {
  return {
    owner: 'alice',
    game: 'puzzle-game',
    at,
    solved: 0,
    wrong: 1,
    skipped: puzzles.length - 1,
    elapsedMs: 60_000,
    misses: missedReferences(puzzles),
  };
}

test('a theme needs two distinct misses and two runs that both include it', () => {
  const a = puzzle('a', 'fork', 'fork');
  const b = puzzle('b', 'fork');
  const c = puzzle('c', 'pin');
  const bank = indexPuzzleChallengeEntries([a, b, c]);
  const suggest = (...runs: PuzzleChallengeRun[]) =>
    recurringThemes(runs, bank, ['fork', 'pin']);
  expect(suggest(sprint(1, a, b))).toEqual([]);
  expect(suggest(sprint(1, a), sprint(2, a))).toEqual([]);
  expect(suggest(sprint(1, a, b), sprint(2, c))).toEqual([]);
  expect(suggest(sprint(1, a, a, b), sprint(2, b))).toEqual([
    { theme: 'fork', runs: 2, misses: 2, puzzles: [a, b] },
  ]);
});

test('Sprint skips count and matching transfer puzzles follow misses in bank order', () => {
  const first = puzzle('first', 'fork');
  const second = puzzle('second', 'fork');
  const extra = puzzle('extra', 'fork');
  const another = puzzle('another', 'fork');
  const unrelated = puzzle('unrelated');
  const available = indexPuzzleChallengeEntries([
    extra,
    second,
    unrelated,
    another,
    first,
  ]);
  const runs = [sprint(2, unrelated, first), sprint(1, second)];
  expect(recurringThemes(runs, available, ['fork'])).toEqual([
    {
      theme: 'fork',
      runs: 2,
      misses: 2,
      puzzles: [second, first, extra, another],
    },
  ]);
});

test('Survival uses current labels and ignores missing, changed and unrecognized puzzles', () => {
  const a = puzzle('a', 'unknown');
  const b = puzzle('b', 'unknown');
  const current = [
    puzzle('a', 'pin', 'unknown'),
    puzzle('b', 'pin', 'unknown'),
  ];
  const runs = [sprint(2, a), sprint(1, b)].map((run) => ({
    ...run,
    elapsedMs: null,
  }));
  expect(
    recurringThemes(runs, indexPuzzleChallengeEntries(current), ['pin'])
  ).toEqual([{ theme: 'pin', runs: 2, misses: 2, puzzles: current }]);
  const changed = { ...b, line: ['open', 'new solution'] };
  const choices = ['unknown'];
  expect(
    recurringThemes(runs, indexPuzzleChallengeEntries([a, changed]), choices)
  ).toEqual([]);
  expect(
    recurringThemes(runs, indexPuzzleChallengeEntries([a]), choices)
  ).toEqual([]);
  expect(
    recurringThemes(runs, indexPuzzleChallengeEntries([a, b]), ['other'])
  ).toEqual([]);
});

test('the three distinct exercise sets favor misses, then runs, then choice order', () => {
  const a = puzzle('a', 'pin', 'fork', 'mate', 'alias', 'skewer');
  const b = puzzle('b', 'pin', 'mate', 'skewer', 'alias');
  const c = puzzle('c', 'fork');
  const d = puzzle('d', 'mate', 'alias');
  const extra = puzzle('extra', 'skewer');
  const bank = indexPuzzleChallengeEntries([a, b, c, d, extra]);
  const runs = [sprint(3, a), sprint(2, b, c, d), sprint(1, c)];
  const choices = ['skewer', 'pin', 'fork', 'mate', 'alias'];
  expect(recurringThemes(runs, bank, choices)).toEqual([
    { theme: 'mate', runs: 2, misses: 3, puzzles: [a, b, d] },
    { theme: 'fork', runs: 3, misses: 2, puzzles: [a, c] },
    { theme: 'skewer', runs: 2, misses: 2, puzzles: [a, b, extra] },
  ]);
});
