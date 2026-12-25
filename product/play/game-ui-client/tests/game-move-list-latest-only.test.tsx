import { afterEach, expect, test } from 'bun:test';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import {
  GameMoveList,
  type GameMoveListEntry,
} from '../src/game-move-list/index';

afterEach(cleanup);

const move = (ply: number): GameMoveListEntry => ({
  ply,
  label: String(ply),
  accessibleName: `Move ${String(ply)}`,
  testId: `move-${String(ply)}`,
});

const plies = (first: number, last: number): GameMoveListEntry[] =>
  Array.from({ length: last - first + 1 }, (_, index) => move(first + index));

// regression: capped-move-record-shifts-as-moves-land
test('a record listing only the latest moves keeps each listed move on its own element', async () => {
  const [moves, setMoves] = createSignal(plies(1, 4));
  render(() => (
    <GameMoveList
      moves={moves()}
      perTurn={1}
      current={moves().at(-1)?.ply ?? 0}
      layout="table"
      aria-label="Moves"
      onSelect={() => undefined}
    />
  ));
  const listed = screen.getByTestId('move-3');

  setMoves(plies(2, 5));
  await Promise.resolve();

  expect(screen.queryByTestId('move-1')).toBeNull();
  expect(screen.getByTestId('move-3')).toBe(listed);
});

test('rewinding to the opening scrolls to the first move without marking it as played', async () => {
  const [ply, seek] = createSignal(80);
  const moves = plies(1, 80);
  render(() => (
    <GameMoveList
      moves={moves}
      perTurn={1}
      current={ply()}
      layout="table"
      aria-label="Moves"
      onSelect={seek}
    />
  ));
  const first = screen.getByTestId('move-1').closest('li');
  if (!first) throw new Error('Expected first move');
  const rows = first.parentElement;
  if (!rows) throw new Error('Expected move list');
  const root = rows.parentElement;
  if (!root) throw new Error('Expected move rows');
  rows.style.overflowY = 'auto';
  rows.getBoundingClientRect = () => new DOMRect(0, 0, 200, 160);
  root.getBoundingClientRect = rows.getBoundingClientRect;
  first.getBoundingClientRect = () =>
    new DOMRect(-root.scrollLeft, -rows.scrollTop, 48, 24);
  root.scrollLeft = 450;
  rows.scrollTop = 600;
  seek(0);
  await waitFor(() => expect(rows.scrollTop).toBe(0));
  expect(root.scrollLeft).toBe(0);
  expect(root.querySelector('[aria-current="step"]')).toBeNull();
});

test('stepping through a turn does not regroup the move history', () => {
  const [ply, seek] = createSignal(1);
  let hiddenReads = 0;
  const moves = plies(1, 120).map((entry) => ({
    ...entry,
    get ply() {
      if (entry.ply > 2) hiddenReads++;
      return entry.ply;
    },
  }));
  render(() => (
    <GameMoveList
      moves={moves}
      perTurn={2}
      current={ply()}
      layout="turn"
      aria-label="Moves"
      onSelect={seek}
    />
  ));
  hiddenReads = 0;
  seek(2);
  flush();
  expect(hiddenReads).toBe(0);
  expect(screen.getByTestId('move-2').getAttribute('aria-current')).toBe(
    'step'
  );
  seek(3);
  flush();
  expect(screen.queryByTestId('move-2')).toBeNull();
  expect(screen.getByTestId('move-3').getAttribute('aria-current')).toBe(
    'step'
  );
});

test('seeking a large table keeps move numbers, selection and focused buttons stable', () => {
  const [ply, seek] = createSignal(500);
  const moves = plies(1, 1000);
  render(() => (
    <GameMoveList
      moves={moves}
      perTurn={1}
      current={ply()}
      layout="table"
      aria-label="Moves"
      onSelect={seek}
    />
  ));
  const list = screen.getByRole('list');
  const button = screen.getByTestId('move-500');
  button.focus();
  expect(list.childElementCount).toBeLessThanOrEqual(80);
  expect(button.closest('li')?.getAttribute('aria-posinset')).toBe('500');
  expect(button.closest('li')?.getAttribute('aria-setsize')).toBe('1000');
  screen.getByTestId('move-501').click();
  flush();
  expect(untrack(ply)).toBe(501);
  expect(document.activeElement).toBe(button);
  seek(1000);
  flush();
  expect(document.activeElement).toBe(screen.getByTestId('move-1000'));
  expect(screen.getByTestId('move-1000').getAttribute('aria-current')).toBe(
    'step'
  );
  seek(0);
  flush();
  expect(screen.getByTestId('move-1')).toBeInTheDocument();
  expect(list.querySelector('[aria-current]')).toBeNull();
});

test('manual scrolling loads adjacent turns without moving the edge row or seeking', async () => {
  const [current, seek] = createSignal(1);
  const moves = plies(1, 200);
  render(() => (
    <GameMoveList
      moves={moves}
      perTurn={1}
      current={current()}
      layout="table"
      aria-label="Moves"
      onSelect={seek}
    />
  ));
  const rows = screen.getByRole('list');
  Object.defineProperties(rows, {
    clientHeight: { value: 100 },
    scrollHeight: { value: 800 },
  });
  const edge = screen.getByTestId('move-80').closest('li');
  if (!edge) throw new Error('Missing move 80');
  edge.getBoundingClientRect = () =>
    new DOMRect(
      0,
      [...rows.children].indexOf(edge) * 10 - rows.scrollTop,
      60,
      10
    );
  rows.scrollTop = 700;
  rows.dispatchEvent(new Event('scroll'));
  await waitFor(() =>
    expect(screen.getByTestId('move-120')).toBeInTheDocument()
  );
  expect(rows.scrollTop).toBe(300);
  expect(edge.getBoundingClientRect().top).toBe(90);
  expect(untrack(current)).toBe(1);
  rows.scrollTop = 0;
  rows.dispatchEvent(new Event('scroll'));
  await waitFor(() =>
    expect(screen.getByTestId('move-1')).toHaveAttribute('aria-current', 'step')
  );
});

test('the reversed phone strip pages back from the latest move without shifting its edge', async () => {
  const moves = plies(1, 200);
  render(() => (
    <GameMoveList
      moves={moves}
      perTurn={1}
      current={200}
      layout="table"
      locked
      aria-label="Moves"
      onSelect={() => {
        throw new Error('Scrolling must not seek');
      }}
    />
  ));
  const rows = screen.getByRole('list');
  const root = rows.parentElement;
  const edge = screen.getByTestId('move-121').closest('li');
  if (!root || !edge) throw new Error('Missing strip or move 121');
  root.style.flexDirection = 'row-reverse';
  Object.defineProperties(root, {
    clientWidth: { value: 100 },
    scrollWidth: { value: 800 },
  });
  edge.getBoundingClientRect = () =>
    new DOMRect(
      [...rows.children].indexOf(edge) * 10 - root.scrollLeft - 700,
      0,
      10,
      60
    );
  root.scrollLeft = -700;
  root.dispatchEvent(new Event('scroll'));
  await waitFor(() =>
    expect(screen.getByTestId('move-81')).toBeInTheDocument()
  );
  expect(root.scrollLeft).toBe(-300);
  expect(edge.getBoundingClientRect().left).toBe(0);
  root.scrollLeft = 0;
  root.dispatchEvent(new Event('scroll'));
  await waitFor(() =>
    expect(screen.getByTestId('move-200')).toHaveAttribute(
      'aria-current',
      'step'
    )
  );
});
