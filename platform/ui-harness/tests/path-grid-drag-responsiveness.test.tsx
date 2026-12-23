import { expect, test } from 'bun:test';
import { PathGridBoard } from '@platform/game-board-ui-client/path-grid-board';
import { createPathGridPointer } from '@platform/game-board-ui-client/path-grid-pointer';
import { fireEvent } from '@solidjs/testing-library';
import { renderUi as render } from './render';

test('mouse drags on large boards cross borders within 4px instead of waiting for 20% of a cell', () => {
  const root = document.createElement('div');
  let reads = 0;
  root.getBoundingClientRect = () => {
    reads++;
    return new DOMRect(0, 0, 1000, 1000);
  };
  const log: (number | string)[] = [];
  const pointer = createPathGridPointer(
    {
      columns: 4,
      rows: 4,
      label: 'Large board',
      testId: 'large-board',
      endpoints: [],
      lines: [],
      cellLabel: String,
      onTraceStart: (i) => log.push(i),
      onTraceMove: (i) => log.push(i),
      onTraceEnd: () => log.push('end'),
      onTraceCancel: (reason) => log.push(reason),
    },
    () => root
  );
  const mouse = (type: string, x: number, y: number) =>
    new PointerEvent(type, {
      pointerId: 1,
      button: 0,
      isPrimary: true,
      pointerType: 'mouse',
      clientX: x,
      clientY: y,
    });
  pointer.down(mouse('pointerdown', 125, 125));
  pointer.move(mouse('pointermove', 251, 125));
  expect(log).toEqual([0]);
  pointer.move(mouse('pointermove', 254, 125));
  expect(log).toEqual([0, 1]);
  pointer.up(mouse('pointerup', 254, 125));
  expect(log).toEqual([0, 1, 'end']);
  expect(reads).toBe(1);
});

function withImmediateResizeObserver(run: () => void): void {
  const original = Object.getOwnPropertyDescriptor(
    globalThis,
    'ResizeObserver'
  );
  class ImmediateResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe() {
      this.callback([], this);
    }
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: ImmediateResizeObserver,
  });
  try {
    run();
  } finally {
    if (original) Object.defineProperty(globalThis, 'ResizeObserver', original);
  }
}

test('initial ResizeObserver observation during pointerdown does not invalidate cached bounds', () => {
  withImmediateResizeObserver(() => {
    const log: string[] = [];
    const view = render(() => (
      <PathGridBoard
        columns={3}
        rows={2}
        label="Path grid"
        testId="path-grid"
        endpoints={[
          { cell: 0, label: '1', tone: 'red', connected: false },
          { cell: 2, label: '1', tone: 'red', connected: false },
        ]}
        lines={[]}
        cellLabel={(index) => `Cell ${index}`}
        onTraceStart={(index) => log.push(`start:${index}`)}
        onTraceMove={(index) => log.push(`move:${index}`)}
        onTraceEnd={() => log.push('end')}
      />
    ));
    const root = view.getByRole('group', { name: 'Path grid' });
    let reads = 0;
    root.getBoundingClientRect = () => {
      reads++;
      return new DOMRect(10, 20, 240, 160);
    };
    const send = (type: string, x: number, y: number) =>
      fireEvent(
        root,
        new PointerEvent(type, {
          clientX: 10 + x,
          clientY: 20 + y,
          pointerId: 1,
          button: 0,
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          pointerType: 'mouse',
        })
      );
    send('pointerdown', 40, 40);
    send('pointermove', 120, 40);
    send('pointerup', 120, 40);
    expect(log).toEqual(['start:0', 'move:1', 'end']);
    expect(reads).toBe(1);
    view.unmount();
  });
});
