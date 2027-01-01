import { expect, test } from 'bun:test';
import { DiscDropBoard } from '@product/game-board-ui-client/disc-drop-board';
import {
  createEvent,
  fireEvent,
  render,
  screen,
} from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

// regression: held-enter-drops-disc-for-next-player
test('holding Enter on a column presses it once', () => {
  const view = render(() => (
    <DiscDropBoard
      cells={Array.from({ length: 42 }, () => 0)}
      columns={7}
      rows={6}
      active={1}
      winning={[]}
      interactive
      label="Connect Four"
      prompt="Pick a column to drop your disc"
      previewPrompt={(column) => `Drop in column ${column + 1}`}
      testId="held-enter-board"
      columnTestId={(column) => `held-enter-column-${column + 1}`}
      cellLabel={() => 'Empty'}
      columnLabel={(column) => `Column ${column + 1}`}
      onDrop={() => undefined}
    />
  ));
  try {
    const column = screen.getByTestId('held-enter-column-4');
    const press = (init: KeyboardEventInit) => {
      const event = createEvent.keyDown(column, init);
      fireEvent(column, event);
      return event.defaultPrevented;
    };
    expect(press({ key: 'Enter' })).toBe(false);
    expect(press({ key: 'Enter', repeat: true })).toBe(true);
    expect(press({ key: 'Tab', repeat: true })).toBe(false);
  } finally {
    view.unmount();
  }
});

test('only a fresh request on a live board focuses a column, without playing it', () => {
  const [active, play] = createSignal(true);
  const [request, focus] = createSignal({ column: 3, sequence: 1 });
  const drops: number[] = [];
  const view = render(() => (
    <DiscDropBoard
      cells={Array.from({ length: 42 }, () => 0)}
      columns={7}
      rows={6}
      active={1}
      winning={[]}
      interactive={active()}
      focusRequest={request()}
      label="Practice"
      testId="practice-board"
      columnTestId={(column) => `column-${column + 1}`}
      cellLabel={() => 'Empty'}
      columnLabel={(column) => `Column ${column + 1}`}
      onDrop={(column) => drops.push(column)}
    />
  ));
  try {
    const first = view.getByTestId('column-1');
    const fourth = view.getByTestId('column-4');
    flush();
    expect(fourth).not.toHaveFocus();
    first.focus();
    play(false);
    focus({ column: 3, sequence: 2 });
    flush();
    play(true);
    flush();
    expect(first).toHaveFocus();
    focus({ column: 3, sequence: 3 });
    flush();
    expect(fourth).toHaveFocus();
    expect(fourth.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);
    first.focus();
    focus({ column: 3, sequence: 3 });
    flush();
    expect(first).toHaveFocus();
    focus({ column: 3, sequence: 4 });
    flush();
    expect(fourth).toHaveFocus();
    expect(drops).toEqual([]);
  } finally {
    view.unmount();
  }
});
