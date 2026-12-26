// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';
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

class ControlledResizeObserver implements ResizeObserver {
  static instances: ControlledResizeObserver[] = [];
  readonly callback: ResizeObserverCallback;
  readonly targets = new Set<Element>();
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    ControlledResizeObserver.instances.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
  emit(width: number, height: number): void {
    const size: ResizeObserverSize = { inlineSize: width, blockSize: height };
    this.callback(
      [...this.targets].map((target) => ({
        target,
        borderBoxSize: [size],
        contentBoxSize: [size],
        devicePixelContentBoxSize: [size],
        contentRect: new DOMRectReadOnly(0, 0, width, height),
      })),
      this
    );
  }
}

function nextFrame(
  raf: (cb: FrameRequestCallback) => number
): Promise<void> {
  return new Promise((resolve) => {
    raf(() => resolve());
  });
}

// regression: move-list-resize-private-raf
test('resizing a table move list finishes in the shared animation frame', async () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  ControlledResizeObserver.instances = [];
  globalThis.ResizeObserver = ControlledResizeObserver;
  const view = document.defaultView;
  if (view === null) throw new Error('Expected a window');
  const originalRaf = view.requestAnimationFrame.bind(view);
  let rafCalls = 0;
  view.requestAnimationFrame = (cb) => {
    rafCalls += 1;
    return originalRaf(cb);
  };

  try {
    render(() => (
      <GameMoveList
        moves={[move(1), move(2), move(3), move(4), move(5), move(6)]}
        perTurn={2}
        current={6}
        layout="table"
        aria-label="Moves"
        onSelect={() => undefined}
      />
    ));
    flush();
    await nextFrame(originalRaf);
    await nextFrame(originalRaf);

    const list = document.querySelector('[data-layout="table"]');
    if (!(list instanceof HTMLElement))
      throw new Error('Expected a table move list');
    const observer = ControlledResizeObserver.instances.find((each) =>
      each.targets.has(list)
    );
    if (observer === undefined)
      throw new Error('Expected the move list to observe its own size');

    const before = rafCalls;
    observer.emit(280, 160);
    expect(rafCalls).toBe(before + 1);
    await nextFrame(originalRaf);
    expect(rafCalls).toBe(before + 1);
  } finally {
    view.requestAnimationFrame = originalRaf;
    globalThis.ResizeObserver = originalResizeObserver;
  }
});
