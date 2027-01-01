import { afterEach, expect, spyOn, test } from 'bun:test';
import { createCompositeFit } from '@product/game-stage-fit-client/viewport-fit';
import { createRoot, flush } from 'solid-js';

const ROOM = 311;
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
});

function holdFrames() {
  const frames: FrameRequestCallback[] = [];
  const request = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (run) => frames.push(run)
  );
  const cancel = spyOn(window, 'cancelAnimationFrame').mockImplementation(
    () => undefined
  );
  cleanups.push(() => {
    request.mockRestore();
    cancel.mockRestore();
  });
  return (): void => {
    for (const run of frames.splice(0)) run(0);
  };
}

function reportSizes() {
  const original = globalThis.ResizeObserver;
  const watching = new Map<ResizeObserver, Set<Element>>();
  const calls = new Map<ResizeObserver, ResizeObserverCallback>();
  globalThis.ResizeObserver = class implements ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      calls.set(this, callback);
      watching.set(this, new Set());
    }
    observe(target: Element): void {
      watching.get(this)?.add(target);
    }
    unobserve(target: Element): void {
      watching.get(this)?.delete(target);
    }
    disconnect(): void {
      watching.get(this)?.clear();
    }
  };
  cleanups.push(() => {
    globalThis.ResizeObserver = original;
  });
  return (changed: Element): void => {
    for (const [observer, targets] of watching)
      if (targets.has(changed)) calls.get(observer)?.([], observer);
  };
}

function drawTable(height: number) {
  const table = document.createElement('div');
  const drawn = { height };
  Object.defineProperties(table, {
    offsetTop: { value: 0 },
    offsetHeight: { get: () => drawn.height },
    scrollHeight: { get: () => drawn.height },
  });
  return { table, drawn };
}

function giveSizes(
  box: HTMLElement,
  content: HTMLElement,
  drawnHeight: () => number
) {
  const zoom = () => Number(content.style.zoom || 1);
  Object.defineProperties(box, {
    clientWidth: { value: 312 },
    clientHeight: { value: ROOM },
    scrollWidth: { value: 312 },
    scrollHeight: {
      get: () => Math.max(ROOM, Math.round(drawnHeight() * zoom())),
    },
  });
  Object.defineProperties(content, {
    scrollWidth: { get: () => Math.round(312 / zoom()) },
    scrollHeight: {
      get: () => Math.max(Math.round(ROOM / zoom()), drawnHeight()),
    },
  });
  return zoom;
}

function mountTable(height: number) {
  const nextFrame = holdFrames();
  const changed = reportSizes();
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const box = document.createElement('div');
  const content = document.createElement('div');
  const wrapper = document.createElement('div');
  wrapper.style.display = 'contents';
  let shown = drawTable(height);
  wrapper.append(shown.table);
  content.append(wrapper);
  box.append(content);
  fixed.append(box);
  document.body.append(fixed);
  const zoom = giveSizes(box, content, () => shown.drawn.height);
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  cleanups.push(() => {
    dispose();
    fixed.remove();
  });
  const settle = async (): Promise<void> => {
    for (let frame = 0; frame < 12; frame++) {
      flush();
      await Promise.resolve();
      nextFrame();
    }
  };
  return {
    zoom,
    settle,
    grow: (next: number): void => {
      shown.drawn.height = next;
      changed(shown.table);
    },
    replace: (next: number): void => {
      shown.table.remove();
      shown = drawTable(next);
      wrapper.append(shown.table);
    },
  };
}

// regression: hearts-pass-button-out-of-reach
test('a board in a wrapper without a box is fitted when it grows later', async () => {
  const board = mountTable(230);
  await board.settle();
  expect(board.zoom()).toBe(1);
  board.grow(418);
  await board.settle();
  expect(board.zoom()).toBeCloseTo((ROOM - 1) / 418);
});

test('growth right after a fit, while the shared watcher rests, still counts', async () => {
  const board = mountTable(230);
  flush();
  await Promise.resolve();
  board.grow(418);
  await board.settle();
  expect(board.zoom()).toBeCloseTo((ROOM - 1) / 418);
});

test('a board in a wrapper without a box gets its full size back', async () => {
  const board = mountTable(418);
  await board.settle();
  expect(board.zoom()).toBeLessThan(1);
  board.grow(230);
  await board.settle();
  expect(board.zoom()).toBe(1);
});

test('a board drawn anew inside the wrapper is followed as well', async () => {
  const board = mountTable(230);
  await board.settle();
  board.replace(418);
  await board.settle();
  expect(board.zoom()).toBeCloseTo((ROOM - 1) / 418);
  board.grow(230);
  await board.settle();
  expect(board.zoom()).toBe(1);
});
