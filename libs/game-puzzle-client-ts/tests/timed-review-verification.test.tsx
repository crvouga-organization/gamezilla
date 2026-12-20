import { afterEach, expect, test } from 'bun:test';
import type { SprintMode } from '@libs/game-puzzle-client-ts/puzzle-sprint';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { game, mountSprint } from './sprint-fixture';

afterEach(cleanup);

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

async function start(mode: SprintMode) {
  const run = mountSprint('alice', undefined, mode);
  run.local.answer();
  const label = mode === 'timed' ? 'Start 60-second sprint' : 'Start survival';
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
  const frame = screen.getByTestId('chess-puzzle-board-frame');
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300);
  frame.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
}

test('a timed retry can expire with a solve without creating a device best or saving solutions', async () => {
  const { move, clock, storage } = await start('timed');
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
