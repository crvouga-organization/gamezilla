import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import {
  ClockProvider,
  type ClockProviderProps,
  type FramePort,
} from '@platform/clock-client/solid';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import type { ColorScheme } from '@platform/ui-shared/colors-types';
import {
  GameTile,
  type GameTileMotif,
  type GameTileSize,
} from '@product/game-ui-client/game-tile';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, For, flush } from 'solid-js';

type CanvasWork = {
  sizes: number[];
  blockingEncodes: number;
  encodes: boolean;
  tileWidth: number;
};
const canvas: CanvasWork = {
  sizes: [],
  blockingEncodes: 0,
  encodes: true,
  tileWidth: 40,
};
const { Image: PageImage, FileReader: PageReader } = globalThis;

function instantImage(): HTMLImageElement {
  const image = document.createElement('img');
  const setSource = image.setAttribute.bind(image);
  image.setAttribute = (name, value) => {
    setSource(name, value);
    if (name === 'src')
      queueMicrotask(() => image.dispatchEvent(new Event('load')));
  };
  return image;
}

function instantReader() {
  const reader = {
    result: '',
    onload: (): void => undefined,
    readAsDataURL: (blob: Blob): void => {
      void blob.text().then((text) => {
        reader.result = `data:image/png,${text}`;
        reader.onload();
      });
    },
  };
  return reader;
}

beforeEach(() => {
  Object.assign(canvas, {
    sizes: [],
    blockingEncodes: 0,
    encodes: true,
    tileWidth: 40,
  });
  Object.assign(globalThis, {
    Image: instantImage,
    FileReader: instantReader,
  });
  spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, canvas.tileWidth, canvas.tileWidth)
  );
  Object.assign(HTMLCanvasElement.prototype, {
    getContext: () => ({
      drawImage: (_image: unknown, _x: number, _y: number, size: number) => {
        canvas.sizes.push(size);
      },
    }),
  });
  spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(canvas.encodes ? new Blob([`p${canvas.sizes.length}`]) : null)
  );
  spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => {
    canvas.blockingEncodes += 1;
    return 'data:,';
  });
});

afterEach(() => {
  cleanup();
  mock.restore();
  Object.assign(globalThis, { Image: PageImage, FileReader: PageReader });
});

function paintClock() {
  const frames = new Map<number, (at: number) => void>();
  const timeouts = new Map<unknown, () => void>();
  const ids = { next: 0 };
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (run) => {
      ids.next += 1;
      frames.set(ids.next, run);
      return ids.next;
    },
    cancel: (id) => {
      frames.delete(id);
    },
  };
  const timers: ClockProviderProps['timers'] = {
    setTimeout: (run) => {
      ids.next += 1;
      timeouts.set(ids.next, run);
      return ids.next;
    },
    clearTimeout: (id) => {
      timeouts.delete(id);
    },
    setInterval: () => 0,
    clearInterval: () => undefined,
  };
  const runDue = (): void => {
    const dueFrames = [...frames.values()];
    frames.clear();
    for (const run of dueFrames) run(0);
    const dueTimeouts = [...timeouts.values()];
    timeouts.clear();
    for (const run of dueTimeouts) run();
  };
  const settleJobs = async (): Promise<void> => {
    for (let step = 0; step < 40; step++) await Promise.resolve();
    flush();
  };
  const paint = async (): Promise<void> => {
    for (let step = 0; step < 4; step++) {
      runDue();
      await settleJobs();
    }
  };
  return { clock: { now: () => 0 }, timers, frame, paint };
}

function mountTiles(
  motifs: readonly GameTileMotif[],
  size: GameTileSize = 'md',
  scheme: ColorScheme = 'dark'
) {
  const { clock, timers, frame, paint } = paintClock();
  const [colors, setColors] = createSignal<ColorScheme>(scheme);
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <ThemeProvider
        colorScheme={colors()}
        fixedLayout={{ width: 390, height: 844 }}
      >
        <For each={motifs}>
          {(motif) => <GameTile motif={motif} size={size} />}
        </For>
      </ThemeProvider>
    </ClockProvider>
  ));
  return {
    paint,
    recolor: (next: ColorScheme) => {
      setColors(next);
      flush();
    },
    pictures: () =>
      [...view.container.querySelectorAll('img')].map((img) => img.src),
    drawings: () => view.container.querySelectorAll('span > svg').length,
  };
}

test('tiles that look the same are drawn once, after paint, for every later visit', async () => {
  const first = mountTiles(['discs', 'discs', 'discs']);
  expect(canvas.sizes).toHaveLength(0);
  await first.paint();
  expect(canvas.sizes).toHaveLength(1);
  expect(new Set(first.pictures()).size).toBe(1);
  expect(first.pictures()).toHaveLength(3);
  expect(first.drawings()).toBe(3);
  cleanup();

  const again = mountTiles(['discs']);
  expect(again.pictures()).toHaveLength(1);
  expect(again.drawings()).toBe(0);
  await again.paint();
  expect(canvas.sizes).toEqual([128]);
  expect(canvas.blockingEncodes).toBe(0);
});

test('a change of colors draws once more and never shows the old colors', async () => {
  const tiles = mountTiles(['cards', 'cards'], 'md', 'dark');
  await tiles.paint();
  const dark = tiles.pictures();
  tiles.recolor('light');
  expect(tiles.pictures()).toEqual([]);
  expect(tiles.drawings()).toBe(2);
  await tiles.paint();
  expect(canvas.sizes).toHaveLength(2);
  expect(tiles.pictures()).toHaveLength(2);
  expect(tiles.pictures()).not.toEqual(dark);
  tiles.recolor('dark');
  expect(tiles.pictures()).toEqual(dark);
  await tiles.paint();
  expect(canvas.sizes).toHaveLength(2);
});

test('a large tile shows the small picture until its own sharper one is ready', async () => {
  const small = mountTiles(['fleet']);
  await small.paint();
  const [little] = small.pictures();
  cleanup();
  canvas.tileWidth = 300;
  const cover = mountTiles(['fleet'], 'cover');
  expect(cover.pictures()).toEqual([little ?? '']);
  await cover.paint();
  expect(canvas.sizes).toEqual([128, 512]);
  expect(cover.pictures()).not.toEqual([little ?? '']);
});

test('a picture that failed is tried again by the next tile', async () => {
  canvas.encodes = false;
  const failed = mountTiles(['walls']);
  await failed.paint();
  expect(failed.pictures()).toEqual([]);
  expect(failed.drawings()).toBe(1);
  cleanup();
  canvas.encodes = true;
  const next = mountTiles(['walls']);
  await next.paint();
  expect(next.pictures()).toHaveLength(1);
});

test('a tile with no room yet keeps its live drawing', async () => {
  canvas.tileWidth = 0;
  const tiles = mountTiles(['court']);
  await tiles.paint();
  expect(canvas.sizes).toHaveLength(0);
  expect(tiles.drawings()).toBe(1);
});
