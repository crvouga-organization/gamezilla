import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { PuzzleChallengeMode } from '@product/game-puzzle-client/puzzle-challenge';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { game, mountPuzzleChallenge } from './puzzle-challenge-fixture';

afterEach(cleanup);

const start = { sprint: 'Start 60-second sprint', survival: 'Start survival' };
const savedRun = '1 completed run on this device';
const practice = /Practice missed puzzles/;

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

async function setup(
  mode: PuzzleChallengeMode,
  storage = new KvImplInMemory()
) {
  const run = mountPuzzleChallenge('alice', storage, mode);
  run.local.answer();
  await screen.findByText(/^Puzzles ready/);
  function move(action: string) {
    run.board().onAction(action);
    flush();
  }
  function advance(ms: number) {
    run.clock.advance(ms);
    flush();
  }
  return { ...run, mode, move, advance };
}

async function restart({ mode, storage }: Awaited<ReturnType<typeof setup>>) {
  await screen.findByText(savedRun);
  cleanup();
  const snapshot = () =>
    Promise.all([
      storage.get(asKeyword(`puzzles.training/${mode}-history-v1`)),
      storage.get(asKeyword(`puzzles.training/${mode}-v1`)),
    ]);
  const saved = await snapshot();
  const run = await setup(mode, storage);
  await screen.findByText(savedRun);
  expect(screen.queryByRole('button', { name: practice })).toBeNull();
  click(/Run history/);
  click(practice);
  expect(screen.queryByTestId('puzzle-clock')).toBeNull();
  run.advance(65_000);
  expect(screen.getByTestId('puzzle-challenge-board')).toBeVisible();
  expect(run.board().interactive).toBe(true);
  async function expectHome(summary: string) {
    expect(screen.getByText(summary)).toBeVisible();
    expect(
      screen.getByText('Practice leaves scores and ratings unchanged.')
    ).toBeVisible();
    expect(screen.getByText(savedRun)).toBeVisible();
    const next = mode === 'sprint' ? /sprint$/ : /survival$|streak$/;
    expect(screen.getByRole('button', { name: next })).toBeEnabled();
    expect(run.exited()).toBe(false);
    expect(await snapshot()).toEqual(saved);
  }
  return { ...run, expectHome };
}

test('sprint practices wrong and skipped puzzles in order after restart without raising the best', async () => {
  const run = await setup('sprint');
  click(start.sprint);
  run.move('win');
  run.move('mistake');
  click('Skip puzzle');
  run.advance(60_000);
  const retry = await restart(run);
  expect(retry.board().position).toBe('start1-open');
  retry.move('right');
  expect(retry.board().position).toBe('start2-open');
  retry.move('right');
  await retry.expectHome('Practice complete');
  expect(screen.getByText('2 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.getByText('Best on this device: 1 solved')).toBeVisible();
});

test('survival practices the full missed line after restart without awarding a streak', async () => {
  const run = await setup('survival');
  click(start.survival);
  run.move('first');
  run.advance(1000);
  run.move('mistake');
  const retry = await restart(run);
  expect(retry.board().position).toBe('start0-open');
  retry.move('first');
  retry.advance(1000);
  retry.move('finish');
  await retry.expectHome('Practice complete');
  expect(screen.getByText('1 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.queryByText(/Best streak on this device/)).toBeNull();
});

test('a wrong practice answer advances and ending early leaves the saved sprint intact', async () => {
  const run = await setup('sprint');
  click(start.sprint);
  click('Skip puzzle');
  run.move('mistake');
  run.advance(60_000);
  const retry = await restart(run);
  retry.move('mistake');
  expect(retry.board().position).toBe('start1-open');
  click('End practice');
  await retry.expectHome('Practice ended early');
  expect(screen.getByText('0 solved · 1 wrong · 0 skipped')).toBeVisible();
});

test('older scores without saved puzzle references remain readable without offering practice', async () => {
  const storage = new KvImplInMemory();
  await storage.put(asKeyword('puzzles.training/sprint-history-v1'), {
    [asKeyword('puzzles.training/runs')]: [
      {
        owner: 'alice',
        game: game.rules.id,
        at: 0,
        solved: 3,
        wrong: 1,
        skipped: 0,
        elapsedMs: 60_000,
      },
    ],
  });
  await setup('sprint', storage);
  await screen.findByText(savedRun);
  click(/Run history/);
  expect(screen.getByText('3 solved')).toBeVisible();
  expect(
    screen.getByText('Missed puzzles unavailable on this device')
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: practice })).toBeNull();
});
