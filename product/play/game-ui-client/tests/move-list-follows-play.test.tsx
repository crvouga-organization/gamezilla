import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  GameMoveList,
  type GameMoveListEntry,
} from '../src/game-move-list/index';

afterEach(cleanup);

const move = (index: number): GameMoveListEntry => ({
  ply: index + 1,
  label: String(index + 1),
  accessibleName: `Move ${String(index + 1)}`,
  testId: `move-${String(index + 1)}`,
});

async function framesPass(list: HTMLElement, frames: number): Promise<void> {
  const view = list.ownerDocument.defaultView;
  if (view === null) throw new Error('Expected a window');
  for (let frame = 0; frame < frames; frame += 1)
    await new Promise((resolve) => view.requestAnimationFrame(resolve));
}

function elementIn(list: HTMLElement, selector: string): HTMLElement {
  const found = list.closest<HTMLElement>(selector);
  if (found === null) throw new Error(`Expected ${selector}`);
  return found;
}

async function scrollToTheTop(): Promise<void> {
  const rows = screen.getByRole('list', { name: 'Moves' });
  const root = elementIn(rows, '[data-layout="table"]');
  root.style.flexDirection = 'column';
  Object.defineProperty(rows, 'scrollHeight', { value: 4_000 });
  Object.defineProperty(rows, 'clientHeight', { value: 400 });
  rows.scrollTop = 0;
  fireEvent.scroll(root);
  fireEvent.scroll(rows);
  await framesPass(rows, 2);
  flush();
}

test('the reply to a move brings a reader of earlier turns back to it', async () => {
  const [played, setPlayed] = createSignal(399);
  render(() => (
    <GameMoveList
      moves={Array.from({ length: Math.max(0, played()) }, (_, index) =>
        move(index)
      )}
      perTurn={2}
      current={played()}
      layout="table"
      aria-label="Moves"
      onSelect={() => undefined}
    />
  ));
  flush();
  expect(screen.queryByTestId('move-399')).not.toBeNull();
  await scrollToTheTop();
  expect(screen.queryByTestId('move-399')).toBeNull();

  setPlayed(400);
  flush();

  expect(screen.queryByTestId('move-400')).not.toBeNull();
});
