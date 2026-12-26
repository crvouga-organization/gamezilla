import { afterEach, expect, spyOn, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { PuzzleChallengeMode } from '@product/game-puzzle-client/puzzle-challenge';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { game, mountPuzzleChallenge } from '../puzzle-challenge-fixture';

afterEach(cleanup);

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

async function start(mode: PuzzleChallengeMode) {
  const run = mountPuzzleChallenge('alice', undefined, mode);
  run.local.answer();
  const label = mode === 'sprint' ? 'Start 60-second sprint' : 'Start survival';
  await screen.findByText(label);
  click(label);
  function move(action: string) {
    run.board().onAction(action);
    flush();
  }
  return { ...run, move };
}

function review() {
  click('Review missed puzzle');
  const frame = screen.getByTestId('puzzle-feed-board-frame');
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300);
  frame.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
}

async function judgeAcrossDeadline(action: 'win' | 'mistake') {
  const { clock, move, board } = await start('sprint');
  clock.advance(59_999);
  flush();
  const play = game.rules.play;
  const judge = spyOn(game.rules, 'play').mockImplementationOnce((...args) => {
    clock.reset(clock.now() + 2);
    return play(...args);
  });
  try {
    move(action);
  } finally {
    judge.mockRestore();
  }
  expect(screen.getByText('Time’s up')).toBeVisible();
  expect(screen.getByText('Time used 1:00')).toBeVisible();
  return board;
}

test('an alternate win submitted before expiry still scores when judging crosses the deadline', async () => {
  await judgeAcrossDeadline('win');
  expect(screen.getByText('1 solved · 0 wrong · 0 skipped')).toBeVisible();
  await screen.findByText('Best on this device: 1 solved');
  expect(screen.queryByText(/Review missed/)).toBeNull();
});

test('a mistake submitted before expiry stays reviewable when judging crosses the deadline', async () => {
  const board = await judgeAcrossDeadline('mistake');
  expect(screen.getByText('0 solved · 1 wrong · 0 skipped')).toBeVisible();
  await screen.findByText('1 completed run on this device');
  review();
  expect(screen.getByText('Puzzle 1 · Wrong move')).toBeVisible();
  expect(board().position).toBe('start0-open');
  expect(screen.queryByRole('button', { name: 'first' })).toBeNull();
});

for (const action of ['mistake', 'skip']) {
  test(
    'a ' +
      action +
      ' at expiry cannot add a missed puzzle while timers are suspended',
    async () => {
      const { clock, move } = await start('sprint');
      clock.reset(clock.now() + 60_000);
      if (action === 'skip') click('Skip puzzle');
      else move(action);
      expect(screen.getByText('Time’s up')).toBeVisible();
      expect(screen.getByText('0 solved · 0 wrong · 0 skipped')).toBeVisible();
      expect(screen.queryByText(/Review missed/)).toBeNull();
    }
  );
}

test('a timed retry can expire with a solve without creating a device best or saving solutions', async () => {
  const { move, clock, storage } = await start('sprint');
  move('mistake');
  click('Skip puzzle');
  clock.advance(60_000);
  flush();
  await screen.findByText('1 completed run on this device');
  const at = clock.now();
  click('Retry missed puzzles');
  move('win');
  clock.advance(60_000);
  flush();
  expect(screen.getByText('1 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.queryByText(/Review missed/)).toBeNull();
  expect(await storage.get(asKeyword('puzzles.training/sprint-v1'))).toBeNull();
  expect(
    await storage.get(asKeyword('puzzles.training/sprint-history-v1'))
  ).toEqual({
    [asKeyword('puzzles.training/runs')]: [
      {
        owner: 'alice',
        game: game.rules.id,
        at,
        solved: 0,
        wrong: 1,
        skipped: 1,
        elapsedMs: 60_000,
        misses: [
          expect.stringMatching(/^[0-9a-f]{16}$/),
          expect.stringMatching(/^[0-9a-f]{16}$/),
        ],
      },
    ],
  });
});

test('a failed survival retry at an earlier step keeps the original missed position and score', async () => {
  const { move, clock, board } = await start('survival');
  move('first');
  clock.advance(1000);
  flush();
  move('mistake');
  await screen.findByText('1 completed run on this device');
  click('Retry missed puzzle');
  move('mistake');
  expect(screen.getByText('Wrong move on retry')).toBeVisible();
  expect(document.body.textContent).not.toContain('finish');
  review();
  expect(board().position).toBe('start0-open-first-reply');
  click('Next move');
  click('Back to results');
  expect(screen.getByText('Final streak: 0')).toBeVisible();
  expect(document.body.textContent).not.toContain('finish');
  click('Retry missed puzzle');
  expect(board().position).toBe('start0-open');
  expect(board().marks.solution).toBeNull();
  expect(screen.queryByRole('button', { name: 'finish' })).toBeNull();
  expect(document.body.textContent).not.toContain('finish');
});
