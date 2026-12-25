import { afterEach, expect, test } from 'bun:test';
import type { SprintPuzzle } from '@libs/game-puzzle-client-ts/puzzle-sprint';
import {
  indexSprintPuzzles,
  missedReferences,
  readMisses,
  retryPuzzles,
} from '@libs/game-puzzle-client-ts/sprint-misses';
import type { SprintRun } from '@libs/game-puzzle-client-ts/use-sprint-history';
import { PUZZLE_CANDIDATE_LIMIT } from '@libs/game-puzzle-shared-ts/next-puzzle-selection';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { PUZZLE_NAMESPACE } from './puzzle-turn-games';
import { game, mountSprint } from './sprint-fixture';

afterEach(cleanup);

const score: SprintRun = {
  owner: 'alice',
  game: game.rules.id,
  at: 0,
  elapsedMs: 60_000,
  solved: 2,
  wrong: 1,
  skipped: 1,
};
const original: SprintPuzzle = {
  id: PUZZLE_NAMESPACE + 'a',
  start: 'start0',
  position: 'start0-open',
  line: ['open', 'first', 'reply', 'finish'],
  idx: 1,
  solverSide: 'white',
};
const second: SprintPuzzle = {
  ...original,
  id: PUZZLE_NAMESPACE + 'b',
  start: 'start1',
  position: 'start1-open',
  line: ['open', 'right'],
};

test('a reordered bank retries only the original versions in miss order', () => {
  const run = { ...score, misses: missedReferences([original, second]) };
  const current = { ...original, line: [...original.line] };
  const result = retryPuzzles(run, indexSprintPuzzles([second, current]));
  expect(result).toEqual([original, second]);
  expect(result[0]).toBe(current);
  expect(retryPuzzles(run, indexSprintPuzzles([second]))).toEqual([second]);
  for (const change of [
    { id: 'replacement' },
    { start: 'different start' },
    { position: 'different position' },
    { line: ['open', 'first', 'reply', 'other'] },
    { line: ['open', 'first reply', 'finish'] },
    { idx: 3 },
    { solverSide: 'black' as const },
  ]) {
    const available = indexSprintPuzzles([{ ...original, ...change }, second]);
    expect(retryPuzzles(run, available)).toEqual([second]);
  }
});

test('legacy, malformed and duplicated references cannot introduce extra attempts', () => {
  expect(retryPuzzles(score, indexSprintPuzzles([original]))).toEqual([]);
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
  const { local, board, clock } = mountSprint('alice', storage);
  local.answer();
  await screen.findByText(/Last 2 sprints · Average solved 3/);
  fireEvent.click(await screen.findByText('Start 60-second sprint'));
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
  const { storage, local, board, clock } = mountSprint(
    'alice',
    undefined,
    'survival'
  );
  local.answer();
  fireEvent.click(await screen.findByText('Start survival'));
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
