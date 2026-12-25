import { afterEach, expect, test } from 'bun:test';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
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
