import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { game, mountPuzzleChallenge } from './puzzle-challenge-fixture';

afterEach(cleanup);

const start = 'Start 60-second sprint';
const one = '1 completed run on this device';
const key = asKeyword('puzzles.training/sprint-history-v1');
const runs = asKeyword('puzzles.training/runs');

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

async function setup(
  storage = new KvImplInMemory(),
  survival = false,
  owner = 'alice'
) {
  const run = mountPuzzleChallenge(
    owner,
    storage,
    survival ? 'survival' : 'sprint'
  );
  run.local.answer();
  await screen.findByText(survival ? 'Start survival' : start);
  function move(action: string) {
    run.board().onAction(action);
    flush();
  }
  return { ...run, move };
}

test('sprint history compares completed runs, excluding retries and early stops across restarts', async () => {
  const { move, clock, storage } = await setup();
  click(start);
  move('win');
  move('mistake');
  click('Skip puzzle');
  move('win');
  await screen.findByText(one);
  click('Retry missed puzzles');
  move('win');
  move('win');
  click('New sprint');
  move('win');
  click('End sprint');
  expect(screen.getByText('Sprint ended early')).toBeVisible();
  click('New sprint');
  move('win');
  clock.advance(60000);
  flush();
  const trend = 'Last 2 sprints · Average solved 1.5 · Latest vs previous -1';
  await screen.findByText(trend);
  cleanup();
  await setup(storage, true);
  expect(screen.queryByText('Run history')).toBeNull();
  cleanup();
  await setup(storage, false, 'bob');
  expect(screen.queryByText('Run history')).toBeNull();
  cleanup();
  await setup(storage);
  await screen.findByText(trend);
  click(/Run history/);
  expect(
    screen.getAllByText(/^\d solved$/).map((node) => node.textContent)
  ).toEqual(['1 solved', '2 solved']);
  expect(screen.getByText('1:00 · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.getByText('0:00 · 1 wrong · 1 skipped')).toBeVisible();
  click(/Run history/);
  expect(screen.queryByText('2 solved')).toBeNull();
});

test('survival includes a zero streak and a cleared bank but excludes practice and abandoned streaks', async () => {
  const { move, storage } = await setup(undefined, true);
  click('Start survival');
  move('mistake');
  await screen.findByText(one);
  click(/Run history/);
  expect(screen.getByText('Recent bests · Streak')).toBeVisible();
  expect(screen.getByText('Today 0 · Yesterday —')).toBeVisible();
  click('Retry missed puzzle');
  move('win');
  click('New streak');
  move('win');
  click('End streak');
  click('New streak');
  for (let i = 0; i < 4; i++) move('win');
  await screen.findByText(
    'Last 2 runs · Average streak 2 · Latest vs previous +4'
  );
  click('New streak');
  move('win');
  cleanup();
  await setup(storage, true);
  await screen.findByText('Best streak on this device: 4');
  await screen.findByText(
    'Last 2 runs · Average streak 2 · Latest vs previous +4'
  );
  click(/Run history/);
  expect(screen.getByText('Today 4 · Yesterday —')).toBeVisible();
  expect(screen.getByText('Streak 0')).toBeVisible();
  expect(screen.getByText('Streak 4')).toBeVisible();
  expect(screen.queryByText('Streak 1')).toBeNull();
});

test('recent sprint bests use local calendar days and only this player’s runs for this game', async () => {
  const storage = new KvImplInMemory();
  const run = (at: number, solved: number) => ({
    owner: 'alice',
    game: game.rules.id,
    at,
    solved,
    wrong: 1,
    skipped: 0,
    elapsedMs: 60000,
  });
  const midnight = new Date(2026, 2, 8).getTime();
  const tomorrow = new Date(2026, 2, 9).getTime();
  await storage.put(key, {
    [runs]: [
      { ...run(midnight, 9), owner: 'bob' },
      { ...run(midnight, 8), game: 'another-game' },
      run(midnight + 10, 1),
      run(midnight, 3),
      run(midnight - 1, 0),
      run(new Date(2026, 2, 6, 23, 59).getTime(), 6),
    ],
  });
  const { clock } = await setup(storage);
  await screen.findByText(/Last 4 sprints/);
  clock.set(midnight + 10);
  click(/Run history/);
  expect(screen.getByText('Recent bests · Puzzles solved')).toBeVisible();
  expect(screen.getByText('Today 3 · Yesterday 0')).toBeVisible();
  clock.set(tomorrow - 1);
  flush();
  expect(screen.getByText('Today 3 · Yesterday 0')).toBeVisible();
  clock.advance(1);
  flush();
  expect(screen.getByText('Today — · Yesterday 3')).toBeVisible();
  clock.set(new Date(2026, 2, 10).getTime());
  flush();
  expect(screen.queryByTestId('puzzle-run-recent-bests')).toBeNull();
  click(/Run history/);
  expect(clock.nextDueAt()).toBeNull();
});

test('malformed history stays untouched and cannot prevent a new device best', async () => {
  const storage = new KvImplInMemory();
  const corrupt = {
    [runs]: [
      {
        owner: 'alice',
        game: game.rules.id,
        at: 1,
        solved: 4,
        wrong: 0,
        skipped: 0,
        elapsedMs: 60001,
      },
    ],
  };
  await storage.put(key, corrupt);
  const { move, clock } = await setup(storage);
  await screen.findByText('Run history unavailable on this device.');
  click(start);
  move('win');
  clock.advance(60000);
  flush();
  await screen.findByText('Best on this device: 1 solved');
  expect(await storage.get(key)).toEqual(corrupt);
});

test('damaged rows outside the player and game survive a sprint save and restart', async () => {
  const storage = new KvImplInMemory();
  const score = {
    owner: 'alice',
    game: game.rules.id,
    at: 0,
    solved: 1,
    wrong: 0,
    skipped: 0,
    elapsedMs: 60000,
  };
  const foreign = [
    { ...score, owner: 'bob', solved: -2 },
    { ...score, game: 'another-game', elapsedMs: null },
    null,
    'unknown',
  ];
  await storage.put(key, { [runs]: foreign });
  const { move, clock } = await setup(storage);
  expect(screen.queryByText('Run history')).toBeNull();
  click(start);
  move('win');
  const bob = { ...score, owner: 'bob', solved: 7 };
  await storage.put(key, { [runs]: [bob, ...foreign] });
  clock.advance(60000);
  flush();
  await screen.findByText(one);
  expect(await storage.get(key)).toEqual({
    [runs]: [{ ...score, at: clock.now() }, bob, ...foreign],
  });
  cleanup();
  await setup(storage, false, 'bob');
  await screen.findByText(one);
  click(/Run history/);
  expect(screen.getByText('7 solved')).toBeVisible();
  expect(screen.queryByText('1 solved')).toBeNull();
});

test('a damaged Survival row cannot displace a valid streak or block a new one', async () => {
  const storage = new KvImplInMemory();
  const survival = asKeyword('puzzles.training/survival-history-v1');
  const score = {
    owner: 'alice',
    game: game.rules.id,
    at: 0,
    solved: 2,
    wrong: 0,
    skipped: 0,
    elapsedMs: null,
  };
  const damaged = { ...score, skipped: 1 };
  const previous = Array(10).fill(score);
  await storage.put(survival, { [runs]: [damaged, ...previous] });
  const { move } = await setup(storage, true);
  await screen.findByText(/Last 10 runs · Average streak 2/);
  click('Start survival');
  move('mistake');
  await screen.findByText(/Last 10 runs · Average streak 1.8/);
  const latest = expect.objectContaining({ ...score, solved: 0, wrong: 1 });
  expect((await storage.get(survival))?.[runs]).toEqual([
    latest,
    ...previous.slice(1),
    damaged,
  ]);
});

test('an unreadable history container is never replaced with a new array', async () => {
  const storage = new KvImplInMemory();
  const corrupt = { [runs]: { unexpected: 'format' } };
  await storage.put(key, corrupt);
  const { move, clock } = await setup(storage);
  await screen.findByText('Run history unavailable on this device.');
  click(start);
  move('win');
  clock.advance(60000);
  flush();
  await screen.findByText('Best on this device: 1 solved');
  expect(await storage.get(key)).toEqual(corrupt);
});

test('only the ten newest scores per game and player count toward the average', async () => {
  const storage = new KvImplInMemory();
  const row = {
    owner: 'alice',
    game: game.rules.id,
    at: 0,
    solved: 2,
    wrong: 0,
    skipped: 0,
    elapsedMs: 60000,
  };
  const other = { ...row, game: 'another-game' };
  await storage.put(key, {
    [runs]: [other, ...Array(9).fill(row), { ...row, solved: 12 }],
  });
  const { move, clock } = await setup(storage);
  click(start);
  move('win');
  clock.advance(60000);
  flush();
  await screen.findByText(
    'Last 10 sprints · Average solved 1.9 · Latest vs previous -1'
  );
  const saved = (await storage.get(key))?.[runs];
  expect(saved).toHaveLength(11);
  expect(saved).toContainEqual(other);
  click(/Run history/);
  expect(screen.getByText('Today 2 · Yesterday —')).toBeVisible();
});
