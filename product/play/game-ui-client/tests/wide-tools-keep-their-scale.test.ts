import { expect, spyOn, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { createCompositeFit } from '@product/game-stage-fit-client/viewport-fit';
import { createRoot, flush } from 'solid-js';

const ROOM = { width: 200, height: 221 };

function drawnBoard(toolsWidth: { now: number }) {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const box = document.createElement('div');
  const content = document.createElement('div');
  const board = document.createElement('div');
  content.append(board);
  box.append(content);
  fixed.append(box);
  document.body.append(fixed);
  const zoom = () => Number(content.style.zoom || 1);
  Object.defineProperties(board, {
    offsetTop: { value: 0 },
    offsetHeight: { value: ROOM.height },
    scrollHeight: { value: ROOM.height },
  });
  Object.defineProperties(box, {
    clientWidth: { value: ROOM.width },
    clientHeight: { value: ROOM.height },
    scrollWidth: {
      get: () => Math.max(ROOM.width, Math.round(toolsWidth.now * zoom())),
    },
    scrollHeight: { value: ROOM.height },
  });
  Object.defineProperties(content, {
    scrollWidth: {
      get: () => Math.max(Math.round(ROOM.width / zoom()), toolsWidth.now),
    },
    scrollHeight: { get: () => Math.round(ROOM.height / zoom()) },
  });
  return { fixed, box, content, zoom };
}

async function shownInOneTurn(
  zoom: () => number,
  frames: FrameRequestCallback[]
): Promise<readonly number[]> {
  window.dispatchEvent(new (eventConstructor(window))('resize'));
  flush();
  const shown = [zoom()];
  await Promise.resolve();
  shown.push(zoom());
  for (const run of frames.splice(0)) {
    run(0);
    shown.push(zoom());
  }
  return shown;
}

async function shownScales(
  widths: readonly number[]
): Promise<readonly number[]> {
  const frames: FrameRequestCallback[] = [];
  const request = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (run) => frames.push(run)
  );
  const toolsWidth = { now: ROOM.width };
  const { fixed, box, content, zoom } = drawnBoard(toolsWidth);
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  const shown: number[] = [];
  try {
    for (const width of widths) {
      toolsWidth.now = width;
      for (let turn = 0; turn < 6; turn += 1)
        shown.push(...(await shownInOneTurn(zoom, frames)));
    }
    return shown;
  } finally {
    dispose();
    fixed.remove();
    request.mockRestore();
  }
}

// regression: board-tries-full-size-while-its-tools-are-too-wide
test('a board scaled for its wide tools is never shown at full size while they stay wide', async () => {
  const [beforeTheFirstFit, ...shown] = await shownScales([234]);
  expect(beforeTheFirstFit).toBe(1);
  expect(shown.length).toBeGreaterThan(12);
  expect(new Set(shown)).toEqual(new Set([(ROOM.width - 1) / 234]));
});

test('a board gets its full size back once its tools fit', async () => {
  expect((await shownScales([234])).at(-1)).toBeLessThan(1);
  expect((await shownScales([234, 180])).at(-1)).toBe(1);
});
