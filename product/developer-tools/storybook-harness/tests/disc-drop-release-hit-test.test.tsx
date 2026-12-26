import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { DiscDropBoard } from '@product/game-board-ui-client/disc-drop-board';

function press(
  target: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  point: { readonly clientX?: number; readonly clientY?: number } = {}
): void {
  const event = new PointerEvent(type, {
    bubbles: true,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: point.clientX ?? 0,
    clientY: point.clientY ?? 0,
  });
  Object.defineProperty(event, 'isTrusted', { value: true });
  target.dispatchEvent(event);
}

// regression: disc-drop-release-measured-after-board-changed
// regression: nightly-disc-drop-release-hit-test-count
test('a released touch finds its column before the board changes', async () => {
  const drops: number[] = [];
  const cells = Array.from({ length: 42 }, () => 0);
  const view = render(() => (
    <DiscDropBoard
      cells={cells}
      columns={7}
      rows={6}
      active={1}
      winning={[]}
      interactive
      label="Connect Four"
      testId="board"
      columnTestId={(column) => `column-${column}`}
      columnLabel={(column) => `Column ${column + 1}`}
      cellLabel={(column, row) => `${column}, ${row}`}
      onDrop={(column) => drops.push(column)}
    />
  ));
  await Promise.resolve();
  const column = view.getByTestId('column-2');
  const frame = column.parentElement;
  column.setPointerCapture = () => undefined;
  const aimingAtHitTest: (string | undefined)[] = [];
  const hitTest = document.elementFromPoint;
  document.elementFromPoint = () => {
    aimingAtHitTest.push(frame?.dataset['aiming']);
    return column;
  };
  try {
    press(column, 'pointerdown');
    press(column, 'pointerup');
    expect(aimingAtHitTest).toEqual([]);
    expect(frame?.dataset['aiming']).toBeUndefined();
    expect(drops).toEqual([2]);

    press(column, 'pointerdown', { clientX: 0, clientY: 0 });
    press(column, 'pointermove', { clientX: 10, clientY: 0 });
    press(column, 'pointerup', { clientX: 10, clientY: 0 });
    expect(aimingAtHitTest).toEqual(['true']);
    expect(frame?.dataset['aiming']).toBeUndefined();
    expect(drops).toEqual([2, 2]);
  } finally {
    document.elementFromPoint = hitTest;
    view.unmount();
  }
});
