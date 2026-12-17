import { afterEach, expect, test } from 'bun:test';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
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
