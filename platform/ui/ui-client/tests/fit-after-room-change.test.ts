import { afterEach, expect, test } from 'bun:test';
import { createFitObserver } from '@platform/ui-client/observe-element-resize';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
});

function holdFrames() {
  const frames: FrameRequestCallback[] = [];
  const view = {
    requestAnimationFrame: (run: FrameRequestCallback) => frames.push(run),
    cancelAnimationFrame: () => undefined,
  };
  const nextFrame = (): void => {
    for (const run of frames.splice(0)) run(0);
  };
  return { view, nextFrame };
}

function reportSizes(): () => void {
  const original = globalThis.ResizeObserver;
  let report = (): void => undefined;
  globalThis.ResizeObserver = class implements ResizeObserver {
    private readonly reported = new Map<Element, number>();
    constructor(callback: ResizeObserverCallback) {
      report = () => {
        const entries: ResizeObserverEntry[] = [];
        for (const [target, height] of this.reported) {
          const contentRect = target.getBoundingClientRect();
          if (contentRect.height === height) continue;
          this.reported.set(target, contentRect.height);
          entries.push({
            target,
            contentRect,
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          });
        }
        if (entries.length > 0) callback(entries, this);
      };
    }
    observe(target: Element): void {
      this.reported.set(target, 0);
    }
    unobserve(target: Element): void {
      this.reported.delete(target);
    }
    disconnect(): void {
      this.reported.clear();
    }
  };
  cleanups.push(() => {
    globalThis.ResizeObserver = original;
  });
  return () => report();
}

async function fitRoom(height: number, afterFit?: (size: Room) => void) {
  const { view, nextFrame } = holdFrames();
  const report = reportSizes();
  const room = document.createElement('div');
  const size: Room = { height };
  room.getBoundingClientRect = () => new DOMRect(0, 0, 765, size.height);
  const fits: number[] = [];
  const observer = createFitObserver(view, () => {
    const fit = size.height;
    fits.push(fit);
    afterFit?.(size);
    return fit;
  });
  cleanups.push(() => observer?.disconnect());
  observer?.observe(room);
  report();
  await Promise.resolve();
  const reportInNextFrame = async (): Promise<void> => {
    nextFrame();
    report();
    await Promise.resolve();
  };
  return { fits, size, reportInNextFrame };
}

type Room = { height: number };

// regression: board-cut-after-turning-a-tablet
test('a room that shrinks in the frame after a fit is fitted again', async () => {
  const { fits, size, reportInNextFrame } = await fitRoom(751);
  expect(fits.at(-1)).toBe(751);
  size.height = 702;
  await reportInNextFrame();
  expect(fits.at(-1)).toBe(702);
});

test('the report that follows a fit is not fitted again while the room keeps its size', async () => {
  const { fits, reportInNextFrame } = await fitRoom(751);
  const fitted = fits.length;
  await reportInNextFrame();
  expect(fits).toHaveLength(fitted);
});

test('a fit that changes its own room each time comes to rest, and the next change of the room is fitted', async () => {
  const drift = { by: 1 };
  const { fits, size, reportInNextFrame } = await fitRoom(751, (room) => {
    room.height -= drift.by;
  });
  for (let frame = 0; frame < 6; frame += 1) await reportInNextFrame();
  const rested = fits.length;
  for (let frame = 0; frame < 6; frame += 1) await reportInNextFrame();
  expect(fits).toHaveLength(rested);
  drift.by = 0;
  size.height = 702;
  await reportInNextFrame();
  expect(fits.at(-1)).toBe(702);
});
