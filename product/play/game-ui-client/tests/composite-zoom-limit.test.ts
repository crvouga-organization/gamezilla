import { expect, spyOn, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { createRoot, flush } from 'solid-js';
import { createCompositeFit } from '../src/game-board-stage/viewport-fit';

type Drawing = { followsTheWidth: number; followsTheZoom: number };

function holdFrames() {
  const frames: FrameRequestCallback[] = [];
  const request = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (run) => frames.push(run)
  );
  const cancel = spyOn(window, 'cancelAnimationFrame').mockImplementation(
    () => undefined
  );
  return {
    runAll: (): void => {
      for (const run of frames.splice(0)) run(0);
    },
    restore: (): void => {
      request.mockRestore();
      cancel.mockRestore();
    },
  };
}

function drawStage(room: number, drawing: Drawing) {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const stage = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  const box = document.createElement('div');
  const content = document.createElement('div');
  box.append(content);
  stage.append(box);
  fixed.append(stage);
  document.body.append(fixed);
  const zoom = () => Number(content.style.zoom || 1);
  const drawnHeight = () =>
    Math.round(drawing.followsTheWidth + drawing.followsTheZoom * zoom());
  Object.defineProperties(box, {
    clientWidth: { value: 414 },
    clientHeight: { value: room },
    scrollWidth: { value: 414 },
    scrollHeight: { get: () => Math.max(room, drawnHeight()) },
  });
  Object.defineProperties(content, {
    scrollWidth: { get: () => Math.round(414 / zoom()) },
    scrollHeight: {
      get: () =>
        Math.round(drawing.followsTheWidth / zoom() + drawing.followsTheZoom),
    },
  });
  return { fixed, box, content, zoom };
}

function mountStage(room: number, drawing: Drawing) {
  const frames = holdFrames();
  const { fixed, box, content, zoom } = drawStage(room, drawing);
  const seen: number[] = [];
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  return {
    content,
    zoom,
    seen,
    fits: () => box.scrollHeight <= box.clientHeight,
    settle: async (turns = 90): Promise<void> => {
      for (let turn = 0; turn < turns; turn++) {
        flush();
        await Promise.resolve();
        seen.push(zoom());
        frames.runAll();
        window.dispatchEvent(new (eventConstructor(window))('resize'));
      }
    },
    remove: () => {
      dispose();
      fixed.remove();
      frames.restore();
    },
  };
}

// regression: board-pieces-zoomed-away
test.each([
  { room: 385, followsTheWidth: 414, followsTheZoom: 0 },
  { room: 412, followsTheWidth: 414, followsTheZoom: 0 },
  { room: 385, followsTheWidth: 414, followsTheZoom: 100 },
])(
  'a board that zooming cannot fit keeps its pieces at full size: %o',
  async ({ room, ...drawing }) => {
    const stage = mountStage(room, drawing);
    try {
      await stage.settle();
      expect(stage.fits()).toBe(false);
      expect(stage.content.style.zoom).toBe('');
      expect(Math.min(...stage.seen)).toBeGreaterThan(0.7);
      expect(stage.seen.slice(10).every((zoom) => zoom === 1)).toBe(true);
    } finally {
      stage.remove();
    }
  }
);

test('a board whose tools follow the zoom still zooms until it fits', async () => {
  const stage = mountStage(527, { followsTheWidth: 390, followsTheZoom: 204 });
  try {
    await stage.settle();
    expect(stage.fits()).toBe(true);
    expect(stage.zoom()).toBeCloseTo((527 - 390) / 204, 1);
  } finally {
    stage.remove();
  }
});

test('a board given up on is fitted again once its drawing changes', async () => {
  const drawing = { followsTheWidth: 414, followsTheZoom: 20 };
  const stage = mountStage(385, drawing);
  try {
    await stage.settle();
    expect(stage.content.style.zoom).toBe('');
    Object.assign(drawing, { followsTheWidth: 300, followsTheZoom: 160 });
    await stage.settle();
    expect(stage.fits()).toBe(true);
    expect(stage.zoom()).toBeLessThan(1);
    expect(stage.zoom()).toBeGreaterThan(0.4);
  } finally {
    stage.remove();
  }
});

// regression: card-table-shrinks-in-steps
test('a table whose cards grow with the room finds its zoom in two steps', async () => {
  const stage = mountStage(494, { followsTheWidth: 197, followsTheZoom: 406 });
  try {
    await stage.settle();
    expect(stage.fits()).toBe(true);
    expect(stage.zoom()).toBeGreaterThan(((493 - 197) / 406) * 0.99);
    expect(new Set(stage.seen.filter((zoom) => zoom < 1)).size).toBe(2);
  } finally {
    stage.remove();
  }
});
