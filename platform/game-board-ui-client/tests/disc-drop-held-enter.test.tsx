import { expect, test } from 'bun:test';
import { DiscDropBoard } from '@platform/game-board-ui-client/disc-drop-board';
import {
  createEvent,
  fireEvent,
  render,
  screen,
} from '@solidjs/testing-library';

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
