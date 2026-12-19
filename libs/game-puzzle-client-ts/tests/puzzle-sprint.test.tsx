import { afterEach, expect, test } from 'bun:test';
import { sprintMove } from '@libs/game-puzzle-client-ts/puzzle-sprint';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mountSetup } from './puzzle-play-view-fixture';
import { game, mountSprint } from './sprint-fixture';

afterEach(cleanup);
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => {
  fireEvent.click(button(name));
  flush();
};
const start = 'Start 60-second sprint';
async function playing() {
  const run = mountSprint();
  expect(screen.queryByText(start)).toBeNull();
  run.local.answer();
  await screen.findByText(start);
  expect(screen.getByText('Puzzles ready: 4')).toBeVisible();
  click(start);
  return run;
}

test('a sprint is opt-in and a watcher cannot launch it', () => {
  const [stage, setStage] = createSignal<'waiting' | 'ready'>('waiting');
  let started = 0;
  mountSetup({
    get stage() {
      return stage();
    },
    onSprint: () => {
      started++;
    },
  });
  expect(screen.queryByText('Puzzle sprint')).toBeNull();
  setStage('ready');
  flush();
  expect(started).toBe(0);
  click('Puzzle sprint');
  expect(started).toBe(1);
});

test('only distinct valid previously rated positions qualify, with full lines and missed puzzles replayed', async () => {
  const { clock, board } = await playing();
  const move = (action: string) => {
    board().onAction(action);
    flush();
  };
  expect(board().position).toBe('start0-open');
  expect(board().marks.solution).toBeNull();
  expect(board().lastAction).toBe('open');
  expect(document.body.textContent).not.toContain('finish');
  expect(screen.getByTestId('chess-puzzle-clock').textContent).toBe('1:00');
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
  expect(screen.getByTestId('chess-puzzle-clock').textContent).toBe('0:01');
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
  expect(screen.queryByTestId('puzzle-sprint-board')).toBeNull();
  click('Back to puzzles');
  expect(exited()).toBe(true);
  cleanup();
  const other = mountSprint('carol', storage);
  other.local.answer();
  await screen.findByText(/Finish a rated puzzle/);
  expect(screen.queryByText(/Best on this device/)).toBeNull();
  cleanup();
  const back = mountSprint('alice', storage);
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
  const after = sprintMove(solo, position, 'one');
  if (typeof after === 'string') throw new Error('first step cannot finish');
  expect(after.position).toBe('start-one');
  expect(sprintMove(solo, after, 'two')).toBe('solved');
});

test('unreadable device storage does not block practice, and a partial line earns no credit', async () => {
  const storage = new KvImplInMemory({
    onFault: () => new Error('unavailable'),
  });
  const { local, clock, board } = mountSprint('alice', storage);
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
