import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { PuzzleChallengeMode } from '@product/game-puzzle-client/puzzle-challenge';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { mountPuzzleChallenge } from './puzzle-challenge-fixture';

afterEach(cleanup);

const start = { sprint: 'Start 60-second sprint', survival: 'Start survival' };
const next = { sprint: 'New sprint', survival: 'New streak' };
const suggestion = 'puzzle-practice-theme-fork';
const themes = { a: ['fork'], b: ['fork'], c: ['fork'], d: ['pin'] };

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

async function setup(
  mode: PuzzleChallengeMode,
  storage = new KvImplInMemory(),
  tags = themes
) {
  const run = mountPuzzleChallenge('alice', storage, mode, tags);
  run.local.answer();
  await screen.findByText(/^Puzzles ready/);
  function snapshot() {
    return Promise.all([
      storage.get(asKeyword(`puzzles.training/${mode}-history-v1`)),
      storage.get(asKeyword(`puzzles.training/${mode}-v1`)),
    ]);
  }
  function move(action: string) {
    run.board().onAction(action);
    flush();
  }
  function advance() {
    run.clock.advance(65_000);
    flush();
  }
  return { ...run, snapshot, move, advance };
}

async function saveTwoRuns(mode: PuzzleChallengeMode, tags = themes) {
  const run = await setup(mode, undefined, tags);
  click(start[mode]);
  run.move('win');
  run.move('mistake');
  if (mode === 'sprint') run.advance();
  await screen.findByText('1 completed run on this device');
  click(next[mode]);
  run.move('win');
  run.move('right');
  if (mode === 'sprint') click('Skip puzzle');
  run.move('mistake');
  await screen.findByText(/Last 2 /);
  return run;
}

for (const mode of ['sprint', 'survival'] as const) {
  test(`${mode} history practices missed forks before other forks without changing scores`, async () => {
    const run = await saveTwoRuns(mode);
    const saved = await run.snapshot();
    cleanup();
    const practice = await setup(mode, run.storage);
    await screen.findByText(/Last 2 /);
    expect(screen.queryByTestId(suggestion)).toBeNull();
    click(/Run history/);
    expect(screen.getByTestId(suggestion)).toBeVisible();
    click(/Practice FORK/);
    expect(screen.queryByTestId('puzzle-clock')).toBeNull();
    practice.advance();
    const first = practice.board().position;
    practice.move('right');
    expect([first, practice.board().position].sort()).toEqual([
      'start1-open',
      'start2-open',
    ]);
    practice.move('right');
    expect(practice.board().position).toBe('start0-open');
    practice.move('win');
    expect(screen.getByText('Practice complete')).toBeVisible();
    expect(screen.getByText('3 solved · 0 wrong · 0 skipped')).toBeVisible();
    expect(await practice.snapshot()).toEqual(saved);
  });
}

test('two missed forks in just one run do not establish a repeated theme', async () => {
  const run = await setup('sprint');
  click(start.sprint);
  click('Skip puzzle');
  run.move('mistake');
  run.advance();
  await screen.findByText('1 completed run on this device');
  click(next.sprint);
  run.move('win');
  run.move('right');
  run.move('right');
  run.move('mistake');
  await screen.findByText(/Last 2 sprints/);
  click(/Run history/);
  expect(screen.queryByTestId(suggestion)).toBeNull();
});

test('missing the same puzzle twice does not count as two distinct misses', async () => {
  const run = await setup('survival');
  click(start.survival);
  run.move('mistake');
  await screen.findByText('1 completed run on this device');
  click(next.survival);
  run.move('mistake');
  await screen.findByText(/Last 2 runs/);
  click(/Run history/);
  expect(screen.queryByTestId(suggestion)).toBeNull();
});

test('unknown themes and labels outside the game’s practice list stay hidden', async () => {
  const tags = ['unknown', 'short'];
  await saveTwoRuns('sprint', { ...themes, b: tags, c: tags });
  click(/Run history/);
  expect(screen.queryByTestId(/^puzzle-practice-theme-/)).toBeNull();
  expect(
    screen.queryByRole('button', { name: /Practice UNKNOWN|SHORT/ })
  ).toBeNull();
});
