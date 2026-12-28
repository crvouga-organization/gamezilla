import { afterEach, expect, test } from 'bun:test';
import {
  type PuzzleChallengeEntry,
  puzzleChallengeMove,
} from '@product/game-puzzle-client/puzzle-challenge';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { game, mountPuzzleChallenge } from './puzzle-challenge-fixture';

afterEach(cleanup);

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

async function startSprint() {
  const run = mountPuzzleChallenge();
  run.local.answer();
  const start = 'Start 60-second sprint';
  await screen.findByText(/^Puzzles ready/);
  click(start);
  return run;
}

test('a move delivered before suspended timer callbacks cannot earn a late solve', async () => {
  const { clock, board } = await startSprint();
  clock.reset(clock.now() + 65_000);
  board().onAction('win');
  flush();
  expect(screen.getByText('Time’s up')).toBeVisible();
  expect(screen.getByText('Time used 1:00')).toBeVisible();
  expect(screen.getByText('0 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.queryByText(/Best on this device/)).toBeNull();
});

test('skipping during an automatic reply cancels the old board and retries from its original position', async () => {
  const { clock, board } = await startSprint();
  const oldAction = board().onAction;
  oldAction('first');
  flush();
  expect(board().interactive).toBe(false);
  click('Skip puzzle');
  clock.advance(2_000);
  flush();
  oldAction('win');
  flush();
  expect(board().position).toBe('start1-open');
  click('End sprint');
  expect(screen.getByText('0 solved · 0 wrong · 1 skipped')).toBeVisible();
  expect(clock.nextDueAt()).toBeNull();
  click('Retry missed puzzles');
  oldAction('win');
  flush();
  expect(board().position).toBe('start0-open');
  expect(board().interactive).toBe(true);
  expect(screen.getByTestId('puzzle-clock').textContent).toBe('1:00');
});

test('expiry in the middle of a forced reply grants no credit and leaves no board timers', async () => {
  const { clock, board } = await startSprint();
  clock.advance(59_999);
  flush();
  board().onAction('first');
  flush();
  expect(board().interactive).toBe(false);
  clock.advance(1);
  flush();
  expect(screen.getByText('Time’s up')).toBeVisible();
  expect(screen.getByText('0 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(clock.nextDueAt()).toBeNull();
});

test('illegal replies invalidate a puzzle even when the solver followed the line', () => {
  const puzzle: PuzzleChallengeEntry = {
    id: 'broken',
    start: 'start',
    position: 'start-open',
    line: ['open', 'first', 'illegal', 'last'],
    idx: 1,
    solverSide: 'white',
  };
  expect(puzzleChallengeMove(game, puzzle, 'illegal')).toBe(puzzle);
  expect(puzzleChallengeMove(game, puzzle, 'last')).toBe('wrong');
  expect(puzzleChallengeMove(game, puzzle, 'first')).toBe('invalid');
  expect(puzzleChallengeMove(game, puzzle, 'win')).toBe('solved');
});

test('Puzzle Challenges let a solo solver play every step without an opponent reply', () => {
  const solo = {
    ...game,
    puzzles: { ...game.puzzles, lineMode: 'solver-only' as const },
  };
  const entry: PuzzleChallengeEntry = {
    id: 'solo',
    start: 'start',
    position: 'start',
    line: ['first', 'last'],
    idx: 0,
    solverSide: 'white',
  };
  const next = puzzleChallengeMove(solo, entry, 'first');
  expect(next).toEqual({ ...entry, idx: 1, position: 'start-first' });
  if (typeof next !== 'string')
    expect(puzzleChallengeMove(solo, next, 'last')).toBe('solved');
});
