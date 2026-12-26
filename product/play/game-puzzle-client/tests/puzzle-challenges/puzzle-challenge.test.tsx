import { afterEach, expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { puzzleChallengeMove } from '@product/game-puzzle-client/puzzle-challenge';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mountSetup } from '../puzzle-practice/puzzle-feed/puzzle-feed-play-view-fixture';
import { game, mountPuzzleChallenge } from './puzzle-challenge-fixture';

afterEach(cleanup);
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => {
  fireEvent.click(button(name));
  flush();
};
const start = 'Start 60-second sprint';
async function playing() {
  const run = mountPuzzleChallenge();
  expect(screen.queryByText(start)).toBeNull();
  run.local.answer();
  await screen.findByText(start);
  expect(screen.getByText('Puzzles ready: 4')).toBeVisible();
  expect(screen.getByText('How many can you solve in a minute?')).toBeVisible();
  click(start);
  return run;
}

test('Puzzle Challenges are opt-in and a watcher cannot launch either one', () => {
  const [stage, setStage] = createSignal<'waiting' | 'ready'>('waiting');
  const started: string[] = [];
  mountSetup({
    get stage() {
      return stage();
    },
    onPuzzleChallenge: (mode) => {
      started.push(mode);
    },
  });
  expect(screen.queryByText('Puzzle Sprint')).toBeNull();
  expect(screen.queryByText('Puzzle Survival')).toBeNull();
  setStage('ready');
  flush();
  expect(started).toEqual([]);
  click('Puzzle Sprint');
  click('Puzzle Survival');
  expect(started).toEqual(['sprint', 'survival']);
});

test('a game without a catalogue importer can replay distinct rated positions in Puzzle Sprint', async () => {
  const { clock, board } = await playing();
  const move = (action: string) => {
    board().onAction(action);
    flush();
  };
  expect(board().position).toBe('start0-open');
  expect(board().marks.solution).toBeNull();
  expect(board().lastAction).toBe('open');
  expect(document.body.textContent).not.toContain('finish');
  expect(screen.getByTestId('puzzle-clock').textContent).toBe('1:00');
  move('illegal');
  move('first');
  expect(board().interactive).toBe(false);
  move('finish');
  clock.advance(1000);
  flush();
  expect(board().position).toBe('start0-open-first-reply');
  expect(board().interactive).toBe(true);
  expect(screen.getByText(/0 solved/)).toBeVisible();
  move('finish');
  expect(board().position).toBe('start1-open');
  move('mistake');
  expect(screen.getByText(/Wrong move/)).toBeVisible();
  click('Skip puzzle');
  move('win');
  expect(screen.getByText('2 solved · 1 wrong · 1 skipped')).toBeVisible();
  expect(clock.nextDueAt()).toBeNull();
  click('Retry missed puzzles');
  expect(board().position).toBe('start1-open');
  move('right');
  expect(board().position).toBe('start2-open');
  move('right');
  expect(screen.getByText('2 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.queryByText('Retry missed puzzles')).toBeNull();
  click('New sprint');
  click('End sprint');
  expect(screen.getByText('0 solved · 0 wrong · 0 skipped')).toBeVisible();
});

test('timeout excludes a partial line and late actions, best score survives for only this account', async () => {
  const { clock, board, storage, exited } = await playing();
  clock.advance(59_999);
  flush();
  expect(screen.getByTestId('puzzle-clock').textContent).toBe('0:01');
  board().onAction('win');
  flush();
  const late = board().onAction;
  clock.advance(1);
  flush();
  late('win');
  flush();
  expect(screen.getByText('Time’s up')).toBeVisible();
  expect(screen.getByText('1 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.getByText('Time used 1:00')).toBeVisible();
  expect(screen.queryByTestId('puzzle-challenge-board')).toBeNull();
  click('Back to puzzles');
  expect(exited()).toBe(true);
  cleanup();
  const other = mountPuzzleChallenge('carol', storage);
  other.local.answer();
  await screen.findByText(/Finish a rated puzzle/);
  expect(screen.queryByText(/Best on this device/)).toBeNull();
  cleanup();
  const back = mountPuzzleChallenge('alice', storage);
  back.local.answer();
  await screen.findByText('Best on this device: 1 solved');
  click(start);
  cleanup();
  expect(back.clock.nextDueAt()).toBeNull();
});

test('a solver-only game can progress through a line without an opponent', () => {
  const solo = {
    ...game,
    puzzles: { ...game.puzzles, lineMode: 'solver-only' as const },
  };
  const position = {
    id: 'a',
    start: 'start',
    position: 'start',
    idx: 0,
    line: ['one', 'two'],
    solverSide: 'white' as const,
  };
  const after = puzzleChallengeMove(solo, position, 'one');
  if (typeof after === 'string') throw new Error('first step cannot finish');
  expect(after.position).toBe('start-one');
  expect(puzzleChallengeMove(solo, after, 'two')).toBe('solved');
});

test('unreadable device storage does not block practice, and a partial line earns no credit', async () => {
  const storage = new KvImplInMemory({
    onFault: () => new Error('unavailable'),
  });
  const { local, clock, board } = mountPuzzleChallenge('alice', storage);
  local.answer();
  await screen.findByText(/Device best unavailable/);
  click(start);
  board().onAction('first');
  flush();
  clock.advance(62_000);
  flush();
  expect(screen.getByText('0 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.getByText('Time used 1:00')).toBeVisible();
  click('New sprint');
  board().onAction('win');
  flush();
  click('End sprint');
  expect(screen.getByText('1 solved · 0 wrong · 0 skipped')).toBeVisible();
  expect(screen.getByText(/Device best unavailable/)).toBeVisible();
});

test('survival rules are available before the first move', async () => {
  const run = mountPuzzleChallenge('alice', new KvImplInMemory(), 'survival');
  run.local.answer();
  await screen.findByText('Start survival');
  expect(screen.getByText('How many can you solve in a row?')).toBeVisible();
  expect(screen.getByText(/Take your time/)).toBeVisible();
  expect(screen.queryByText('Run history')).toBeNull();
  click('Survival rules');
  expect(
    screen.getByText(/The first wrong move ends your streak/)
  ).toBeVisible();
});

async function survival(storage = new KvImplInMemory()) {
  const run = mountPuzzleChallenge('alice', storage, 'survival');
  expect(screen.queryByText('Start survival')).toBeNull();
  run.local.answer();
  await screen.findByText('Start survival');
  expect(screen.getByText('Puzzles ready: 4')).toBeVisible();
  expect(
    screen.queryByText(/The first wrong move ends your streak/)
  ).toBeNull();
  click('Start survival');
  const move = (action: string) => {
    run.board().onAction(action);
    flush();
  };
  return { ...run, move };
}

test('survival ends at the first legal mistake, even mid-line, and retry cannot add streak credit', async () => {
  const { clock, board, move } = await survival();
  expect(screen.queryByTestId('puzzle-clock')).toBeNull();
  expect(screen.queryByText('Skip puzzle')).toBeNull();
  expect(clock.nextDueAt()).toBeNull();
  move('illegal');
  move('first');
  expect(board().interactive).toBe(false);
  move('mistake');
  clock.advance(120_000);
  flush();
  expect(board().position).toBe('start0-open-first-reply');
  expect(screen.getByText('Streak 0 · Puzzle 1 of 4')).toBeVisible();
  const stale = board().onAction;
  move('mistake');
  expect(screen.getByText('Wrong move on puzzle 1')).toBeVisible();
  expect(screen.getByText('Final streak: 0')).toBeVisible();
  expect(screen.queryByTestId('puzzle-challenge-board')).toBeNull();
  click('Retry missed puzzle');
  expect(board().position).toBe('start0-open');
  expect(screen.getByText(/Your streak stays the same/)).toBeVisible();
  stale('win');
  flush();
  expect(board().position).toBe('start0-open');
  move('win');
  expect(screen.getByText('Missed puzzle solved')).toBeVisible();
  expect(screen.getByText('Final streak: 0')).toBeVisible();
  expect(screen.queryByText(/Best streak/)).toBeNull();
  expect(screen.queryByText('Retry missed puzzle')).toBeNull();
  click('New streak');
  expect(board().position).toBe('start0-open');
  move('first');
  click('End streak');
  expect(screen.getByText('Streak ended')).toBeVisible();
  expect(screen.getByText('Final streak: 0')).toBeVisible();
  expect(clock.nextDueAt()).toBeNull();
});

test('survival counts only full lines, replays the missed position and starts a fresh streak', async () => {
  const { clock, board, move, exited } = await survival();
  move('first');
  clock.advance(1000);
  flush();
  move('finish');
  expect(screen.getByText('Streak 1 · Puzzle 2 of 4')).toBeVisible();
  move('mistake');
  expect(screen.getByText('Wrong move on puzzle 2')).toBeVisible();
  expect(screen.getByText('Final streak: 1')).toBeVisible();
  await screen.findByText('Best streak on this device: 1');
  click('Retry missed puzzle');
  expect(board().position).toBe('start1-open');
  move('mistake');
  expect(screen.getByText('Wrong move on retry')).toBeVisible();
  click('Retry missed puzzle');
  move('right');
  expect(screen.getByText('Final streak: 1')).toBeVisible();
  click('New streak');
  expect(screen.getByText('Streak 0 · Puzzle 1 of 4')).toBeVisible();
  move('win');
  move('right');
  move('right');
  move('right');
  expect(screen.getByText('All puzzles played')).toBeVisible();
  await screen.findByText('Best streak on this device: 4');
  expect(screen.getByText('Final streak: 4')).toBeVisible();
  expect(screen.queryByText('Retry missed puzzle')).toBeNull();
  click('Back to puzzles');
  expect(exited()).toBe(true);
});

test('survival records are scoped to this player and are independent from timed sprint scores', async () => {
  const { storage, move } = await survival();
  move('win');
  move('right');
  move('mistake');
  await screen.findByText('Best streak on this device: 2');
  cleanup();
  const timed = mountPuzzleChallenge('alice', storage);
  timed.local.answer();
  await screen.findByText(start);
  expect(screen.queryByText(/Best on this device/)).toBeNull();
  click(start);
  timed.board().onAction('win');
  flush();
  click('End sprint');
  await screen.findByText('Best on this device: 1 solved');
  cleanup();
  const other = mountPuzzleChallenge('bob', storage, 'survival');
  other.local.answer();
  await screen.findByText('Start survival');
  expect(screen.queryByText(/Best streak/)).toBeNull();
  cleanup();
  const back = mountPuzzleChallenge('alice', storage, 'survival');
  back.local.answer();
  await screen.findByText('Best streak on this device: 2');
  click('Start survival');
  click('End streak');
  expect(screen.getByText('Best streak on this device: 2')).toBeVisible();
});

test('leaving between puzzles keeps the streak already earned', async () => {
  const { storage, move } = await survival();
  move('win');
  cleanup();
  const back = mountPuzzleChallenge('alice', storage, 'survival');
  back.local.answer();
  await screen.findByText('Best streak on this device: 1');
});
