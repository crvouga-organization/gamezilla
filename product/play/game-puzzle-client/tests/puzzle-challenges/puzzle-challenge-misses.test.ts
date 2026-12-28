import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { PuzzleChallengeEntry } from '@product/game-puzzle-client/puzzle-challenge';
import {
  indexPuzzleChallengeEntries,
  missedReferences,
  readMisses,
  retryPuzzles,
} from '@product/game-puzzle-client/puzzle-challenge-misses';
import type { PuzzleChallengeRun } from '@product/game-puzzle-client/use-puzzle-challenge-history';
import { PUZZLE_CANDIDATE_LIMIT } from '@product/game-puzzle-shared/puzzle-feed-selection';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { PUZZLE_NAMESPACE } from '../puzzle-turn-games';
import { game, mountPuzzleChallenge } from './puzzle-challenge-fixture';

afterEach(cleanup);

const score: PuzzleChallengeRun = {
  owner: 'alice',
  game: game.rules.id,
  at: 0,
  elapsedMs: 60_000,
  solved: 2,
  wrong: 1,
  skipped: 1,
};
const original: PuzzleChallengeEntry = {
  id: PUZZLE_NAMESPACE + 'a',
  start: 'start0',
  position: 'start0-open',
  line: ['open', 'first', 'reply', 'finish'],
  idx: 1,
  solverSide: 'white',
};
const second: PuzzleChallengeEntry = {
  ...original,
  id: PUZZLE_NAMESPACE + 'b',
  start: 'start1',
  position: 'start1-open',
  line: ['open', 'right'],
};

test('a reordered bank retries only the original versions in miss order', () => {
  const run = { ...score, misses: missedReferences([original, second]) };
  const current = { ...original, line: [...original.line] };
  const result = retryPuzzles(
    run,
    indexPuzzleChallengeEntries([second, current])
  );
  expect(result).toEqual([original, second]);
  expect(result[0]).toBe(current);
  expect(retryPuzzles(run, indexPuzzleChallengeEntries([second]))).toEqual([
    second,
  ]);
  for (const change of [
    { id: 'replacement' },
    { start: 'different start' },
    { position: 'different position' },
    { line: ['open', 'first', 'reply', 'other'] },
    { line: ['open', 'first reply', 'finish'] },
    { idx: 3 },
    { solverSide: 'black' as const },
  ]) {
    const available = indexPuzzleChallengeEntries([
      { ...original, ...change },
      second,
    ]);
    expect(retryPuzzles(run, available)).toEqual([second]);
  }
});

test('legacy, malformed and duplicated references cannot introduce extra attempts', () => {
  expect(retryPuzzles(score, indexPuzzleChallengeEntries([original]))).toEqual(
    []
  );
  const refs = missedReferences([original]);
  expect(readMisses(null, 1)).toEqual([]);
  expect(readMisses([original, ...refs], 2)).toEqual(refs);
  expect(readMisses(['finish', ...refs], 2)).toEqual(refs);
  expect(readMisses(refs, 0)).toEqual([]);
  expect(readMisses([...refs, ...refs], 2)).toEqual(refs);
  const many = Array.from(
    { length: PUZZLE_CANDIDATE_LIMIT + 1 },
    () => original
  );
  expect(missedReferences(many)).toHaveLength(PUZZLE_CANDIDATE_LIMIT);
  expect(readMisses(many, many.length)).toEqual([]);
});

const timed = asKeyword('puzzles.training/sprint-history-v1');
const survival = asKeyword('puzzles.training/survival-history-v1');
const runs = asKeyword('puzzles.training/runs');

test('old and damaged references preserve scores across the next Sprint save', async () => {
  const storage = new KvImplInMemory();
  const other = {
    ...score,
    owner: 'bob',
    misses: missedReferences([original]),
  };
  const anotherGame = {
    ...score,
    game: 'another-game',
    misses: ['other format'],
  };
  const older = { ...score, solved: 4 };
  await storage.put(timed, {
    [runs]: [score, { ...older, misses: [original, null] }, other, anotherGame],
  });
  const { local, board, clock } = mountPuzzleChallenge('alice', storage);
  local.answer();
  await screen.findByText(/Last 2 sprints · Average solved 3/);
  await screen.findByText(/^Puzzles ready/);
  fireEvent.click(screen.getByText('Start 60-second sprint'));
  flush();
  board().onAction('mistake');
  flush();
  fireEvent.click(screen.getByText('Skip puzzle'));
  flush();
  clock.advance(60_000);
  flush();
  await screen.findByText(/Last 3 sprints · Average solved 2/);
  const saved = {
    ...score,
    at: clock.now(),
    solved: 0,
    misses: missedReferences([original, second]),
  };
  expect(await storage.get(timed)).toEqual({
    [runs]: [saved, score, older, other, anotherGame],
  });
  expect(await storage.get(survival)).toBeNull();
});

test('Survival stores the starting puzzle after a mistake halfway through a line', async () => {
  const { storage, local, board, clock } = mountPuzzleChallenge(
    'alice',
    undefined,
    'survival'
  );
  local.answer();
  await screen.findByText(/^Puzzles ready/);
  fireEvent.click(screen.getByText('Start survival'));
  flush();
  board().onAction('first');
  flush();
  clock.advance(1000);
  flush();
  expect(board().position).toBe('start0-open-first-reply');
  board().onAction('mistake');
  flush();
  await screen.findByText('1 completed run on this device');
  const saved = {
    ...score,
    at: clock.now(),
    solved: 0,
    elapsedMs: null,
    skipped: 0,
    misses: missedReferences([original]),
  };
  expect(await storage.get(survival)).toEqual({ [runs]: [saved] });
  expect(await storage.get(timed)).toBeNull();
});
