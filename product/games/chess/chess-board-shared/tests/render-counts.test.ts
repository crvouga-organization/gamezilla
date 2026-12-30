import { describe, expect, it } from 'bun:test';
import {
  createRenderCounter,
  isChessBoardDevInstrumentation,
} from '@product/chess-board-shared/render-counts';

const DEV_FLAG = '__CHESS_BOARD_DEV__';

describe('createRenderCounter', () => {
  it('checks the active instrumentation setting for each render', () => {
    let enabled = false;
    const c = createRenderCounter(() => enabled);
    c.bump('pieces');
    expect(c.snapshot().pieces).toBe(0);
    enabled = true;
    c.bump('pieces');
    const captured = c.snapshot();
    enabled = false;
    c.bump('pieces');
    expect(c.snapshot().pieces).toBe(1);
    c.reset();
    expect(c.snapshot().pieces).toBe(0);
    expect(captured.pieces).toBe(1);
  });

  it('counts and resets when enabled', () => {
    const c = createRenderCounter(() => true);
    c.bump('squares');
    c.bump('pieces');
    c.bump('pieces');
    expect(c.snapshot()).toEqual({
      squares: 1,
      pieces: 2,
      arrows: 0,
      feedback: 0,
      ghost: 0,
    });
    c.reset();
    expect(c.snapshot().pieces).toBe(0);
  });
});

describe('isChessBoardDevInstrumentation', () => {
  it('is false unless the explicit flag is set', () => {
    const prev: unknown = Reflect.get(globalThis, DEV_FLAG);
    try {
      Reflect.deleteProperty(globalThis, DEV_FLAG);
      expect(isChessBoardDevInstrumentation()).toBe(false);
      Reflect.set(globalThis, DEV_FLAG, true);
      const dev: unknown = Reflect.get(import.meta.env, 'DEV');
      expect(isChessBoardDevInstrumentation()).toBe(
        dev === true || dev === 'true'
      );
    } finally {
      if (prev === undefined) Reflect.deleteProperty(globalThis, DEV_FLAG);
      else Reflect.set(globalThis, DEV_FLAG, prev);
    }
  });
});
