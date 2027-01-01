import { expect, test } from 'bun:test';
import { GameBoardStage } from '@product/game-ui-client/game-board-stage';
import { render } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';
import { createStageRoomFit } from '../src/game-board-stage/room-fit';

// regression: board-fit-rebound-on-every-move
test('a move that leaves the board fit as it was measures nothing', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const width = view.innerWidth;
  const set = (value: number) =>
    Object.defineProperty(view, 'innerWidth', { configurable: true, value });
  set(1440);
  const settled = async () => {
    for (let frame = 0; frame < 8; frame++)
      await new Promise((resolve) => view.requestAnimationFrame(resolve));
  };
  const [moves, setMoves] = createSignal(0);
  const mounted = render(() => (
    <GameBoardStage viewportFit="square" preview={moves() < 0}>
      <span>Board</span>
    </GameBoardStage>
  ));
  try {
    const stage = mounted.container.querySelector<HTMLElement>(
      '[data-component="GameBoardStage"]'
    );
    if (!stage) throw new Error('Missing stage');
    let measured = 0;
    stage.getBoundingClientRect = () => {
      measured += 1;
      return new DOMRect(0, 0, 560, 700);
    };
    await settled();
    expect(measured).toBeGreaterThan(0);
    measured = 0;
    setMoves(1);
    flush();
    await settled();
    expect(measured).toBe(0);
  } finally {
    mounted.unmount();
    set(width);
  }
});

function reportSizesAfterFrames(view: Window) {
  const original = globalThis.ResizeObserver;
  const watching = new Map<ResizeObserver, () => void>();
  class FrameResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(): void {
      watching.set(this, () => this.callback([], this));
    }
    unobserve(): void {}
    disconnect(): void {
      watching.delete(this);
    }
  }
  globalThis.ResizeObserver = FrameResizeObserver;
  return {
    nextFrame: async () => {
      await new Promise((resolve) => view.requestAnimationFrame(resolve));
      for (const report of [...watching.values()]) report();
      flush();
    },
    restore: () => {
      globalThis.ResizeObserver = original;
    },
  };
}

function mountBoardInRoom(
  height: () => number,
  present: () => boolean = () => true
) {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const cell = document.createElement('div');
  cell.style.setProperty('--game-stage-room', '1');
  const stage = document.createElement('div');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  box.append(surface);
  stage.append(box);
  cell.append(stage);
  fixed.append(cell);
  document.body.append(fixed);
  const width = () =>
    Number.parseFloat(stage.style.getPropertyValue('--game-board-room')) || 390;
  const drawn = () => (present() ? width() * 0.8628 : 0);
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { get: height },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: width },
    offsetHeight: { get: () => Math.round(drawn()) },
    scrollHeight: { get: () => Math.round(drawn()) },
  });
  surface.getBoundingClientRect = () => new DOMRect(0, 0, width(), drawn());
  const mounted = createRoot((dispose) => ({
    dispose,
    limit: createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    ),
  }));
  return {
    limit: mounted.limit,
    surface,
    remove: () => {
      mounted.dispose();
      fixed.remove();
    },
  };
}

// regression: board-stays-over-its-room-after-focus
test('a board is fitted again when its room shrinks right after it was fitted', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const sizes = reportSizesAfterFrames(view);
  let room = 420;
  const board = mountBoardInRoom(() => room);
  try {
    flush();
    await Promise.resolve();
    expect(board.limit()).toBe(390);

    room = 312;
    await sizes.nextFrame();
    expect(board.limit()).toBe(361);
  } finally {
    board.remove();
    sizes.restore();
  }
});

test('a zero-height frame during rotation does not become the next board size', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const sizes = reportSizesAfterFrames(view);
  let room = 420;
  const board = mountBoardInRoom(() => room);
  try {
    flush();
    await Promise.resolve();
    expect(board.limit()).toBe(390);
    room = 0;
    await sizes.nextFrame();
    expect(board.limit()).toBeUndefined();
    room = 199;
    await sizes.nextFrame();
    expect(board.limit()).toBe(230);
  } finally {
    board.remove();
    sizes.restore();
  }
});

// regression: board-arrives-wider-than-its-room
test('a board that arrives in an empty room is fitted before the next frame', async () => {
  let present = false;
  const board = mountBoardInRoom(
    () => 312,
    () => present
  );
  try {
    flush();
    await Promise.resolve();
    expect(board.limit()).toBeUndefined();

    present = true;
    board.surface.append(document.createElement('div'));
    await new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
    await Promise.resolve();
    expect(board.limit()).toBe(361);
  } finally {
    board.remove();
  }
});
