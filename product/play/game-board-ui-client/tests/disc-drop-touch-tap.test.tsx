import { expect, test } from 'bun:test';
import { DiscDropBoard } from '@product/game-board-ui-client/disc-drop-board';
import { render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

function boardCells(): readonly number[] {
  return Array.from({ length: 42 }, () => 0);
}

function trustedTouchPointer(
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  coords: { readonly x: number; readonly y: number }
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: coords.x,
    clientY: coords.y,
  });
  Object.defineProperties(event, {
    isTrusted: { value: true },
    isPrimary: { value: true },
    pointerId: { value: 1 },
    pointerType: { value: 'touch' },
  });
  return event;
}

test('touch tap on a DiscDropBoard column commits without calling elementFromPoint, while touch drag still hit-tests', () => {
  const cells = boardCells();
  const dropped: number[] = [];
  const view = render(() => (
    <DiscDropBoard
      cells={cells}
      columns={7}
      rows={6}
      active={1}
      winning={[]}
      interactive
      label="Connect Four"
      testId="c4-touch"
      columnTestId={(column) => `c4-touch-column-${column + 1}`}
      cellLabel={() => 'Empty'}
      columnLabel={(column) => `Column ${column + 1}`}
      onDrop={(column) => dropped.push(column)}
    />
  ));
  flush();
  const col3 = screen.getByTestId('c4-touch-column-3');
  const col5 = screen.getByTestId('c4-touch-column-5');
  const original = document.elementFromPoint;
  let hitTests = 0;
  document.elementFromPoint = () => {
    hitTests += 1;
    return col5;
  };
  try {
    col3.setPointerCapture = () => undefined;
    col3.dispatchEvent(trustedTouchPointer('pointerdown', { x: 100, y: 100 }));
    const frame = col3.closest('[data-gestures="true"]');
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('data-aiming')).toBe('true');
    frame?.dispatchEvent(trustedTouchPointer('pointerup', { x: 101, y: 100 }));
    expect(dropped).toEqual([2]);
    expect(hitTests).toBe(0);

    col3.dispatchEvent(trustedTouchPointer('pointerdown', { x: 100, y: 100 }));
    for (let x = 110; x <= 160; x += 5) {
      frame?.dispatchEvent(trustedTouchPointer('pointermove', { x, y: 100 }));
    }
    expect(hitTests).toBe(0);
    frame?.dispatchEvent(trustedTouchPointer('pointerup', { x: 160, y: 100 }));
    expect(dropped).toEqual([2, 4]);
    expect(hitTests).toBe(1);
  } finally {
    document.elementFromPoint = original;
    view.unmount();
  }
});
