import { afterEach, expect, test } from 'bun:test';
import type { PuzzleChallengeMode } from '@product/game-puzzle-client/puzzle-challenge';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { mountPuzzleChallenge } from './puzzle-challenge-fixture';

afterEach(cleanup);

const button = (name: string) => screen.getByRole('button', { name });
function click(name: string) {
  fireEvent.click(button(name));
  flush();
}

function openReview(name: string) {
  click(name);
  const frame = screen.getByTestId('puzzle-feed-board-frame');
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300);
  frame.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
  expect(screen.getByTestId('puzzle-feed-review-board')).toBeVisible();
}

async function play(mode: PuzzleChallengeMode) {
  const run = mountPuzzleChallenge('alice', undefined, mode);
  run.local.answer();
  const start = mode === 'sprint' ? 'Start 60-second sprint' : 'Start survival';
  await screen.findByText(/^Puzzles ready/);
  click(start);
  function move(action: string) {
    run.board().onAction(action);
    flush();
  }
  return { ...run, move };
}

function expectHiddenMove(name: string) {
  expect(document.body.textContent).not.toContain(name);
  expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByLabelText(name)).toBeNull();
}

test('survival review shows the answer only when the player advances to it', async () => {
  const { board, clock, move } = await play('survival');
  move('first');
  clock.advance(1000);
  flush();
  move('mistake');
  await screen.findByText('1 completed run on this device');
  openReview('Review missed puzzle');
  expect(board().position).toBe('start0-open-first-reply');
  expect(button('reply')).toBeVisible();
  expectHiddenMove('finish');
  click('Next move');
  expect(button('finish')).toBeVisible();
  expect(board().position).toBe('start0-open-first-reply-finish');
  click('Previous move');
  expectHiddenMove('finish');
  click('Previous move');
  expectHiddenMove('reply');
  expectHiddenMove('finish');
});

test('sprint reviews only recorded misses at their decision points and retries from the start', async () => {
  const { board, clock, move, storage } = await play('sprint');
  move('first');
  clock.advance(1000);
  flush();
  move('mistake');
  move('right');
  click('Skip puzzle');
  expect(screen.queryByText(/Review missed/)).toBeNull();
  expect(document.body.textContent).not.toContain('finish');
  clock.advance(60_000);
  flush();
  await screen.findByText('1 completed run on this device');
  openReview('Review missed puzzles');
  expect(screen.getByText('Puzzle 1 · Wrong move')).toBeVisible();
  expect(screen.getByText('Missed puzzle 1 of 2')).toBeVisible();
  expect(button('Previous missed puzzle')).toBeDisabled();
  expect(board().mode).toBe('review');
  expect(board().position).toBe('start0-open-first-reply');
  expect(board().interactive).toBe(false);
  expectHiddenMove('finish');
  move('win');
  expect(board().position).toBe('start0-open-first-reply');
  click('Next move');
  expect(board().position).toBe('start0-open-first-reply-finish');
  openReview('Next missed puzzle');
  expect(screen.getByText('Puzzle 3 · Skipped')).toBeVisible();
  expect(screen.getByText('Missed puzzle 2 of 2')).toBeVisible();
  expect(button('Next missed puzzle')).toBeDisabled();
  expect(board().position).toBe('start2-open');
  expectHiddenMove('right');
  openReview('Previous missed puzzle');
  expect(board().position).toBe('start0-open-first-reply');
  expectHiddenMove('finish');
  click('Back to results');
  expect(screen.getByText('1 solved · 1 wrong · 1 skipped')).toBeVisible();
  click('Retry missed puzzles');
  expect(board().position).toBe('start0-open');
  expect(board().mode).toBe('play');
  expect(document.body.textContent).not.toContain('finish');
  move('win');
  move('right');
  expect(screen.getByText('2 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.queryByText(/Review missed/)).toBeNull();
  cleanup();
  const back = mountPuzzleChallenge('alice', storage);
  back.local.answer();
  await screen.findByText('Best on this device: 1 solved');
  await screen.findByText('1 completed run on this device');
});

test('survival reviews the streak-ending move and keeps its result after practice', async () => {
  const { board, move } = await play('survival');
  move('win');
  move('mistake');
  await screen.findByText('1 completed run on this device');
  openReview('Review missed puzzle');
  expect(screen.getByText('Puzzle 2 · Wrong move')).toBeVisible();
  expect(screen.queryByText('Next missed puzzle')).toBeNull();
  expect(board().position).toBe('start1-open');
  click('Next move');
  expect(board().position).toBe('start1-open-right');
  click('Back to results');
  click('Retry missed puzzle');
  move('right');
  expect(screen.getByText('Missed puzzle solved')).toBeVisible();
  expect(screen.getByText('Final streak: 1')).toBeVisible();
  expect(screen.getByText('Best streak on this device: 1')).toBeVisible();
  click('New streak');
  click('End streak');
  expect(screen.queryByText(/Review missed/)).toBeNull();
});
