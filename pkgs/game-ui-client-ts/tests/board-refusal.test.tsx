import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  BoardRefusal,
  GameBoardStage,
} from '@pkgs/game-ui-client-ts/game-board-stage';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

const rail = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'game-session-layout.module.css'
  )
).text();

test('a board’s refusal is drawn in the stage’s feedback line and said aloud, and leaves with the refusal', () => {
  const [reason, setReason] = createSignal<string | null>(
    'That wall would block every path.'
  );
  const mounted = render(() => (
    <GameBoardStage>
      <div data-testid="board">
        <Show when={reason()}>
          {(said) => <BoardRefusal reason={said()} />}
        </Show>
      </div>
    </GameBoardStage>
  ));
  const feedback = mounted.container.querySelector(
    '[data-game-board-feedback]'
  );
  expect(feedback?.textContent).toBe('That wall would block every path.');
  expect(feedback?.hasAttribute('data-board-refusal')).toBe(true);
  expect(screen.getByRole('status').textContent).toBe(
    'That wall would block every path.'
  );
  expect(screen.getByTestId('board').textContent).toBe('');
  setReason(null);
  flush();
  expect(
    mounted.container.querySelector('[data-game-board-feedback]')
  ).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
});

test('a stage with no refusal adds no status line of its own', () => {
  render(() => (
    <GameBoardStage>
      <div data-testid="board" />
    </GameBoardStage>
  ));
  expect(screen.queryByRole('status')).toBeNull();
});

test('a refusal outside a stage is still a status line where the board wrote it', () => {
  render(() => <BoardRefusal reason="Not your turn." />);
  expect(screen.getByRole('status').textContent).toBe('Not your turn.');
});

test('a phone hides board guidance by sight only, and never while it holds a refusal', () => {
  expect(rail).toContain(
    '[data-board-guidance]:not(:focus-within, :has([data-board-refusal]))'
  );
});
