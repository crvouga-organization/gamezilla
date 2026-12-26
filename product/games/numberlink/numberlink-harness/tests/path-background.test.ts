import { expect, test } from 'bun:test';
import startWorker, {
  backgroundActor,
  openBackgroundPainter,
} from '@product/numberlink-client/path-background.actor';

function background() {
  const path = {
    pairId: 'a',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ],
  };
  return {
    width: 1200,
    height: 1200,
    columns: 20,
    rows: 20,
    palette: {
      text: 'black',
      canvas: 'white',
      tones: new Map<'red', string>(),
    },
    frame: {
      pairId: 'drag',
      paths: [path],
      severed: [path],
      showSevered: true,
      active: [],
      styles: new Map([
        ['a', { tone: 'red' as const, stitch: 1, endpoints: [] }],
      ]),
      connected: new Set(['a']),
    },
  };
}

test('the drawing worker advertises the same actor the board opens', () => {
  const posted: unknown[] = [];
  startWorker({
    post: (frame) => posted.push(frame),
    listen: () => {},
    close: () => {},
  });
  expect(posted).toEqual([
    { kind: 'ready', id: expect.any(Number), data: backgroundActor.name },
  ]);
});

test('the offscreen actor draws severed paths and transfers its bitmap', async () => {
  let strokes = 0;
  const original = Object.getOwnPropertyDescriptor(
    globalThis,
    'OffscreenCanvas'
  );
  class Surface {
    getContext() {
      return {
        isContextLost: () => false,
        setTransform() {},
        setLineDash() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {
          strokes++;
        },
      };
    }
    transferToImageBitmap() {
      return { close() {} };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    value: Surface,
  });
  try {
    const data = background();
    expect(backgroundActor.input({ ...data, width: 100000 })).toBe(false);
    expect(backgroundActor.input(data)).toBe(true);
    const bitmap = await backgroundActor.create()(data, {
      signal: new AbortController().signal,
      emit: () => undefined,
    });
    expect(strokes).toBe(3);
    expect(backgroundActor.transferOutput?.(bitmap)).toEqual([bitmap]);
    bitmap.close();
    expect(openBackgroundPainter()).toBeNull();
  } finally {
    if (original)
      Object.defineProperty(globalThis, 'OffscreenCanvas', original);
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  }
});
