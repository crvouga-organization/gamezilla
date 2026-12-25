import { expect, spyOn, test } from 'bun:test';
import { createBackground } from '../src/path-grid-board/background-painter';
import { attachCanvasStroke } from '../src/path-grid-board/canvas-stroke';
import type {
  LiveStroke,
  LiveStrokeFrame,
} from '../src/path-grid-board/live-stroke';

const size = { lastWidth: 1200, lastHeight: 1200, lastCols: 20, lastRows: 20 };
const palette = {
  canvas: 'white',
  text: 'black',
  tones: new Map<'red', string>(),
};
const paths = Array.from({ length: 19 }, (_, y) => ({
  pairId: String(y),
  cells: [
    { x: 0, y },
    { x: 1, y },
  ],
}));
const frame: LiveStrokeFrame = {
  pairId: 'drag',
  active: [{ x: 0, y: 19 }],
  paths,
  severed: paths.slice(0, 1),
  connected: new Set(paths.map((path) => path.pairId)),
  styles: new Map(
    paths.map((path) => [
      path.pairId,
      { tone: 'red', stitch: 1, endpoints: [] },
    ])
  ),
  showSevered: true,
};

class Bitmap {
  readonly width = 1200;
  readonly height = 1200;
  closed = false;
  close() {
    this.closed = true;
  }
}

function painter() {
  let result = Promise.withResolvers<ImageBitmap>();
  let pending = 0;
  let sent = 0;
  let stopped = false;
  return {
    ask() {
      sent++;
      pending++;
      result = Promise.withResolvers<ImageBitmap>();
      return result.promise;
    },
    pending: () => pending,
    stop() {
      stopped = true;
    },
    sent: () => sent,
    stopped: () => stopped,
    finish() {
      pending--;
      const bitmap = new Bitmap();
      result.resolve(bitmap);
      return bitmap;
    },
    fail() {
      result.reject(new Error('context lost'));
    },
  };
}

test('only dense frames start the actor, late bitmaps close and failures leave local drawing available', async () => {
  const actor = painter();
  const background = createBackground(() => actor);
  background.prepare({ ...frame, paths: paths.slice(0, 3) }, palette, size);
  expect(actor.sent()).toBe(0);
  background.prepare(frame, palette, size);
  expect(background.take(frame)).toBeUndefined();
  background.prepare(frame, palette, size);
  expect(actor.sent()).toBe(1);
  const late = actor.finish();
  await Promise.resolve();
  expect(late.closed).toBe(true);
  background.prepare(frame, palette, size);
  const unused = actor.finish();
  await Promise.resolve();
  background.clear();
  expect(unused.closed).toBe(true);
  background.prepare(frame, palette, size);
  actor.fail();
  await Promise.resolve();
  expect(actor.stopped()).toBe(true);
  background.prepare(frame, palette, size);
  expect(actor.sent()).toBe(3);
  expect(background.take(frame)).toBeUndefined();
});

test('repeated misses stop speculative drawing', async () => {
  const actor = painter();
  const background = createBackground(() => actor);
  for (let i = 0; i < 4; i++) {
    background.prepare(frame, palette, size);
    expect(background.take(frame)).toBeUndefined();
    actor.finish();
    await Promise.resolve();
  }
  expect(actor.stopped()).toBe(true);
});

function frameQueue() {
  const frames: FrameRequestCallback[] = [];
  const request = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (callback) => frames.push(callback)
  );
  return {
    async paint() {
      await Promise.resolve();
      frames.shift()?.(0);
    },
    restore: () => request.mockRestore(),
  };
}

test('the drag canvas composites the worker layer and falls back at the paint deadline', async () => {
  const queue = frameQueue();
  const canvas = document.createElement('canvas');
  const root = document.createElement('div');
  const actor = painter();
  const port: LiveStroke = {
    pointer: true,
    openBackgroundPainter: () => actor,
  };
  let composites = 0;
  let strokes = 0;
  Object.defineProperty(canvas, 'getContext', {
    value: () => ({
      setTransform() {},
      setLineDash() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {
        strokes++;
      },
      clearRect() {},
      drawImage() {
        composites++;
      },
    }),
  });
  const detach = attachCanvasStroke(
    () => ({
      columns: 20,
      rows: 20,
      label: 'Board',
      testId: 'board',
      lines: [],
      endpoints: [],
      cellLabel: String,
    }),
    () => root,
    canvas,
    port
  );
  try {
    port.paintFrame?.({ ...frame, severed: [] });
    port.paintFrame?.(frame);
    const fresh = actor.finish();
    await queue.paint();
    expect(composites).toBe(1);
    expect(fresh.closed).toBe(true);
    expect(strokes).toBe(0);
    port.paintFrame?.(frame);
    await queue.paint();
    expect(strokes).toBe(39);
    port.clearFrame?.();
    expect(root.hasAttribute('data-canvas-drag')).toBe(false);
  } finally {
    detach();
    queue.restore();
  }
  expect(actor.stopped()).toBe(true);
});
