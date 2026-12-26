import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import {
  embedScriptValue,
  specialFrameLowEndMoveScript,
  specialFrameRead,
  specialFrameResetScript,
  specialFrameStartScript,
} from './browser/special-frame-fixtures';

const BREAKOUT = '</script>\u2028\u2029>';

function assertEscapedBreakout(script: string): void {
  expect(script.includes(BREAKOUT)).toBe(false);
  expect(script.includes('</script>')).toBe(false);
  expect(script.includes('</')).toBe(false);
  expect(script.includes('\u2028')).toBe(false);
  expect(script.includes('\u2029')).toBe(false);
  expect(script.includes('\\u003c')).toBe(true);
  expect(script.includes('\\u003e')).toBe(true);
  expect(script.includes('\\u002f')).toBe(true);
  expect(script.includes('\\u2028')).toBe(true);
  expect(script.includes('\\u2029')).toBe(true);
}

function createScriptSandbox() {
  const calls: { readonly name: string; readonly args: readonly unknown[] }[] =
    [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
      return name === 'paint' ? 'painted' : undefined;
    };
  const window = {
    boardExample: {
      reset: record('reset'),
      move: record('move'),
      freeze: record('freeze'),
      lowEndDevice: record('lowEndDevice'),
      paint: record('paint'),
    },
  };
  const document = {
    querySelector: (selector: string) => ({
      click: record(`click:${selector}`),
      focus: record(`focus:${selector}`),
    }),
  };
  return { calls, context: { window, document } };
}

test('embedScriptValue escapes script-breakout characters and preserves values', () => {
  const payload = {
    fen: `8/8/8/8/8/8/8/8${BREAKOUT}"\\\n`,
    size: 639.5,
    animations: false,
  };
  const embedded = embedScriptValue(payload);
  expect(embedded.includes('<')).toBe(false);
  expect(embedded.includes('>')).toBe(false);
  expect(embedded.includes('/')).toBe(false);
  expect(embedded.includes('\u2028')).toBe(false);
  expect(embedded.includes('\u2029')).toBe(false);
  expect(JSON.parse(embedded)).toEqual(payload);
  expect(() => embedScriptValue(undefined)).toThrow(TypeError);
});

test('specialFrameStartScript escapes embedded values for promotion moves', () => {
  const fen = `1n5k/P7/8/8/8/8/8/6K1${BREAKOUT}`;
  const startScript = specialFrameStartScript({
    fen,
    size: 639.5,
    orientation: 'black',
    from: 'a7',
    to: 'b8',
    promotion: 'q',
  });
  assertEscapedBreakout(startScript);
  const startSandbox = createScriptSandbox();
  expect(runInNewContext(startScript, startSandbox.context)).toBe('painted');
  expect(startSandbox.calls).toEqual([
    {
      name: 'reset',
      args: [
        {
          fen,
          size: 639.5,
          orientation: 'black',
          showCoordinates: false,
        },
      ],
    },
    { name: 'move', args: ['a7', 'b8'] },
    {
      name: 'click:[data-testid="browser-board-promotion-q"]',
      args: [],
    },
    { name: 'freeze', args: [0] },
    { name: 'focus:[data-testid="browser-board"]', args: [] },
    { name: 'paint', args: [] },
  ]);
});

test('specialFrameStartScript escapes embedded values for non-promotion moves', () => {
  const fen = `1n5k/P7/8/8/8/8/8/6K1${BREAKOUT}`;
  const plainStartScript = specialFrameStartScript({
    fen,
    size: 196,
    orientation: 'white',
    from: 'g1',
    to: 'f3',
  });
  assertEscapedBreakout(plainStartScript);
  const plainSandbox = createScriptSandbox();
  expect(runInNewContext(plainStartScript, plainSandbox.context)).toBe(
    'painted'
  );
  expect(plainSandbox.calls).toEqual([
    {
      name: 'reset',
      args: [
        {
          fen,
          size: 196,
          orientation: 'white',
          showCoordinates: false,
        },
      ],
    },
    { name: 'move', args: ['g1', 'f3'] },
    { name: 'focus:[data-testid="browser-board"]', args: [] },
    { name: 'paint', args: [] },
  ]);
});

test('specialFrameResetScript and specialFrameLowEndMoveScript escape embedded values', () => {
  const fen = `1n5k/P7/8/8/8/8/8/6K1${BREAKOUT}`;

  const resetScript = specialFrameResetScript({
    fen,
    size: 196,
    orientation: 'white',
    showCoordinates: false,
    animations: false,
  });
  assertEscapedBreakout(resetScript);
  const resetSandbox = createScriptSandbox();
  expect(runInNewContext(resetScript, resetSandbox.context)).toBe('painted');
  expect(resetSandbox.calls).toEqual([
    {
      name: 'reset',
      args: [
        {
          fen,
          size: 196,
          orientation: 'white',
          showCoordinates: false,
          animations: false,
        },
      ],
    },
    { name: 'paint', args: [] },
  ]);

  const lowEndScript = specialFrameLowEndMoveScript({
    fen,
    size: 196,
    from: 'e5',
    to: 'f6',
    freezeMs: 150,
  });
  assertEscapedBreakout(lowEndScript);
  const lowEndSandbox = createScriptSandbox();
  expect(runInNewContext(lowEndScript, lowEndSandbox.context)).toBe('painted');
  expect(lowEndSandbox.calls).toEqual([
    { name: 'reset', args: [{ fen, size: 196 }] },
    { name: 'lowEndDevice', args: [true] },
    { name: 'move', args: ['e5', 'f6'] },
    { name: 'freeze', args: [150] },
    { name: 'paint', args: [] },
  ]);
});

test('specialFrameRead escapes embedded move coordinates', () => {
  const readScript = specialFrameRead([{ from: `e5${BREAKOUT}`, to: 'f6' }]);
  assertEscapedBreakout(readScript);
});
