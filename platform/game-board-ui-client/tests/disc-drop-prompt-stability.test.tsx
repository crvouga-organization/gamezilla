import { expect, test } from 'bun:test';
import { DiscDropBoard } from '@platform/game-board-ui-client/disc-drop-board';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function boardCells(): readonly number[] {
  return Array.from({ length: 42 }, () => 0);
}

test('hidden DiscDropBoard prompt updates text in place without replacing child elements on hover', () => {
  const [confirming, setConfirming] = createSignal(false);
  const view = render(() => (
    <DiscDropBoard
      cells={boardCells()}
      columns={7}
      rows={6}
      active={1}
      winning={[]}
      interactive
      confirming={confirming()}
      label="Connect Four"
      prompt="Pick a column to drop your disc"
      previewPrompt={(column) => `Drop in column ${column + 1}`}
      testId="c4-board"
      columnTestId={(column) => `c4-board-column-${column + 1}`}
      cellLabel={() => 'Empty'}
      columnLabel={(column) => `Column ${column + 1}`}
      onDrop={() => undefined}
    />
  ));
  try {
    const prompt = screen.getByTestId('c4-board-prompt');
    expect(prompt.getAttribute('data-notice')).toBe('false');
    expect(prompt.textContent).toBe('Pick a column to drop your disc');
    expect(prompt.firstElementChild).toBeNull();

    fireEvent.pointerMove(screen.getByTestId('c4-board-column-4'));
    flush();
    expect(prompt.textContent).toBe('Drop in column 4');
    expect(prompt.firstElementChild).toBeNull();

    setConfirming(true);
    flush();
    expect(prompt.getAttribute('data-notice')).toBe('true');
    expect(prompt.firstElementChild?.tagName).toBe('SPAN');
  } finally {
    view.unmount();
  }
});
