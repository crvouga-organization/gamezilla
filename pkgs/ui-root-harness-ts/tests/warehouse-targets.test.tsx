import { expect, mock, test } from 'bun:test';
import { useWarehouseGestures } from '@pkgs/sokoban-board-client-ts/gestures';
import { WarehouseTargets } from '@pkgs/sokoban-board-client-ts/view-tools';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { renderUi } from './render';

function Board(props: { tap: (index: number) => void }): JSX.Element {
  const gestures = useWarehouseGestures({
    puzzle: () => props,
    columns: () => 20,
    rows: () => 20,
    step: () => {},
    tap: (index) => props.tap(index),
  });
  return (
    <div ref={gestures.bind}>
      <WarehouseTargets
        columns={20}
        rows={20}
        targets={[{ index: 21, label: 'Zoom to the worker', kind: 'actor' }]}
        tap={props.tap}
      />
    </div>
  );
}

// regression: sokoban-worker-target-under-touch-size
test('a tap that starts on a target acts on it, however far its box reaches past the square', () => {
  const tap = mock((_index: number) => {});
  renderUi(() => <Board tap={tap} />);
  const worker = screen.getByRole('button', { name: 'Zoom to the worker' });
  const at = { button: 0, pointerId: 1, clientX: 5, clientY: 5 };
  fireEvent.pointerDown(worker, at);
  fireEvent.pointerUp(worker, at);
  expect(tap.mock.calls).toEqual([[21]]);
});
