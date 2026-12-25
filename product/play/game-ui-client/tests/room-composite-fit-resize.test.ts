import { expect, mock, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import {
  createFitObserver,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { createRoot, flush } from 'solid-js';
import { createStageRoomFit } from '../src/game-board-stage/room-fit';
import {
  createCompositeFit,
  createViewportSquareFit,
} from '../src/game-board-stage/viewport-fit';

test('composite fit defers zoom when room fit has a pending width update in the same frame', () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const stage = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  stage.style.setProperty('--game-board-room', '682px');
  const box = document.createElement('div');
  const content = document.createElement('div');
  box.append(content);
  stage.append(box);
  fixed.append(stage);
  document.body.append(fixed);
  let boxHeight = 682;
  let contentHeight = 682;
  Object.defineProperties(box, {
    clientWidth: { value: 778 },
    clientHeight: { get: () => boxHeight },
    scrollWidth: { value: 778 },
    scrollHeight: { get: () => Math.max(boxHeight, contentHeight) },
  });
  Object.defineProperties(content, {
    scrollWidth: { get: () => contentHeight },
    scrollHeight: { get: () => contentHeight },
  });
  let latestRoom: number | undefined = 682;
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content,
      () => latestRoom
    );
    return stop;
  });
  try {
    const WindowEvent = eventConstructor(window);
    flush();
    boxHeight = 662;
    latestRoom = 662;
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(content.style.zoom).toBe('');

    stage.style.setProperty('--game-board-room', '662px');
    contentHeight = 720;
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(Number(content.style.zoom)).toBeCloseTo(661 / 720);
  } finally {
    dispose();
    fixed.remove();
  }
});

test('proportional fixed room fit ignores zoomed bounding rect height when computing board ratio', () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  cell.style.setProperty('--game-stage-room', '1');
  box.append(surface);
  stage.append(box);
  cell.append(stage);
  fixed.append(cell);
  document.body.append(fixed);
  let boardSize = 423;
  const origSetProperty = stage.style.setProperty.bind(stage.style);
  stage.style.setProperty = (prop, value, priority) => {
    if (prop === '--game-board-room') {
      const parsed = Number.parseFloat(value ?? '');
      if (Number.isFinite(parsed)) boardSize = parsed;
    }
    origSetProperty(prop, value, priority);
  };
  Object.defineProperties(box, {
    clientWidth: { value: 780 },
    clientHeight: { value: 403 },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: () => boardSize },
    offsetHeight: { get: () => boardSize },
    scrollHeight: { get: () => boardSize },
  });
  surface.style.zoom = '0.75';
  surface.getBoundingClientRect = () =>
    new DOMRect(0, 0, boardSize * 0.75, boardSize * 0.75);
  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    ),
    dispose: stop,
  }));
  try {
    const WindowEvent = eventConstructor(window);
    flush();
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(limit()).toBe(403);
  } finally {
    dispose();
    fixed.remove();
  }
});

test('composite fit settles after child self-fitting boards on mount so it never zooms and forces cascaded layouts', async () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const stage = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  const box = document.createElement('div');
  const content = document.createElement('div');
  const whole = document.createElement('div');
  whole.setAttribute('data-board-fits', 'itself');
  content.append(whole);
  box.append(content);
  stage.append(box);
  fixed.append(stage);
  document.body.append(fixed);

  let boardFit = 390;
  const contentHeight = () => boardFit + 106;
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 480 },
    scrollWidth: { value: 390 },
    scrollHeight: { get: () => Math.max(480, contentHeight()) },
  });
  Object.defineProperties(content, {
    scrollWidth: { value: 390 },
    scrollHeight: { get: () => contentHeight() },
  });

  const zoomSeenByBoard: string[] = [];
  let stopWhole: (() => void) | undefined;
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  try {
    flush();
    stopWhole = settleBeforePaint(window, () => {
      zoomSeenByBoard.push(content.style.zoom);
      boardFit = 374;
      return boardFit;
    });
    await Promise.resolve();
    expect(boardFit).toBe(374);
    expect(zoomSeenByBoard).toEqual(['', '']);
    expect(content.style.zoom).toBe('');
  } finally {
    stopWhole?.();
    dispose();
    fixed.remove();
  }
});

test('fixed-cell room fit skips redundant style probes across resizes once narrowing fails to shrink board height', () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  cell.style.setProperty('--game-stage-room', '1');
  box.append(surface);
  stage.append(box);
  cell.append(stage);
  fixed.append(cell);
  document.body.append(fixed);
  let width = 760;
  let probes = 0;
  const origSetProperty = stage.style.setProperty.bind(stage.style);
  stage.style.setProperty = (prop, value, priority) => {
    if (prop === '--game-board-room') probes += 1;
    origSetProperty(prop, value, priority);
  };
  Object.defineProperties(box, {
    clientWidth: { get: () => width },
    clientHeight: { value: 400 },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: () => width },
    offsetHeight: { value: 520 },
    scrollHeight: { value: 520 },
  });
  surface.getBoundingClientRect = () => new DOMRect(0, 0, width, 520);
  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    ),
    dispose: stop,
  }));
  try {
    const WindowEvent = eventConstructor(window);
    flush();
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(limit()).toBeUndefined();
    const afterFirstProbe = probes;
    expect(afterFirstProbe).toBeGreaterThan(0);

    width = 680;
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    width = 600;
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(limit()).toBeUndefined();
    expect(probes).toBe(afterFirstProbe);
  } finally {
    dispose();
    fixed.remove();
  }
});

function createManualResizeHarness() {
  const originalResizeObserver = globalThis.ResizeObserver;
  const observers: { deliver: () => void }[] = [];
  let disconnected = 0;
  class ManualResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    private active = false;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
      observers.push({
        deliver: () => {
          if (this.active) this.callback([], this);
        },
      });
    }
    observe(): void {
      this.active = true;
    }
    unobserve(): void {}
    disconnect(): void {
      this.active = false;
      disconnected += 1;
    }
  }
  globalThis.ResizeObserver = ManualResizeObserver;
  const frames: FrameRequestCallback[] = [];
  const rafSpy = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (cb) => frames.push(cb)
  );
  const cancelSpy = spyOn(window, 'cancelAnimationFrame').mockImplementation(
    () => undefined
  );
  const flushFrames = () => {
    for (const cb of frames.splice(0)) cb(0);
  };
  return {
    disconnected: () => disconnected,
    flushFrames,
    flushFramesAndResize: () => {
      flushFrames();
      for (const observer of observers) observer.deliver();
    },
    restore: () => {
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
      globalThis.ResizeObserver = originalResizeObserver;
    },
  };
}

function buildFixedStageElements(selfFitting: boolean) {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  cell.style.setProperty('--game-stage-room', '1');
  stage.setAttribute('data-game-board-stage', '');
  const whole = selfFitting ? document.createElement('div') : null;
  if (whole !== null) {
    whole.setAttribute('data-board-fits', 'itself');
    surface.append(whole);
  }
  box.append(surface);
  stage.append(box);
  cell.append(stage);
  fixed.append(cell);
  document.body.append(fixed);
  return { fixed, stage, box, surface, whole };
}

test('self-fitting room fit syncs settled state so initial ResizeObserver and rAF do not re-settle sibling boards', async () => {
  const harness = createManualResizeHarness();
  const { fixed, stage, box, surface, whole } = buildFixedStageElements(true);
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 480 },
    scrollWidth: { value: 390 },
    scrollHeight: { value: 480 },
  });
  Object.defineProperties(surface, {
    scrollWidth: { value: 390 },
    scrollHeight: { value: 480 },
  });
  let siblingReads = 0;
  const siblingRead = () => {
    siblingReads += 1;
    return 374;
  };
  const siblingObserver = createFitObserver(window, siblingRead);
  if (whole !== null) siblingObserver?.observe(whole);
  const stopSibling = settleBeforePaint(window, siblingRead, { passes: 1 });
  const dispose = createRoot((stop) => {
    createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    );
    createCompositeFit(
      () => box,
      () => surface
    );
    return stop;
  });
  try {
    flush();
    await Promise.resolve();
    expect(siblingReads).toBe(1);
    expect(harness.disconnected()).toBeGreaterThanOrEqual(3);
    harness.flushFramesAndResize();
    expect(siblingReads).toBe(1);
  } finally {
    stopSibling();
    siblingObserver?.disconnect();
    dispose();
    fixed.remove();
    harness.restore();
  }
});

test('createStageRoomFit and createCompositeFit settle in one initial pass on mount without redundant layout reads', async () => {
  const { fixed, stage, box, surface } = buildFixedStageElements(false);
  let surfaceReads = 0;
  let compositeReads = 0;
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 480 },
    scrollWidth: { value: 390 },
    scrollHeight: {
      get: () => {
        compositeReads += 1;
        return 390;
      },
    },
  });
  Object.defineProperties(surface, {
    offsetWidth: {
      get: () => {
        surfaceReads += 1;
        return 390;
      },
    },
    offsetHeight: { value: 390 },
    scrollWidth: { value: 390 },
    scrollHeight: { value: 390 },
  });
  surface.getBoundingClientRect = () => new DOMRect(0, 0, 390, 390);

  const { limit, dispose } = createRoot((stop) => {
    const room = createStageRoomFit(
      () => stage,
      () => box,
      () => surface,
      {
        onLimit: (fit) => {
          if (fit !== undefined)
            stage.style.setProperty('--game-board-room', `${fit}px`);
        },
      }
    );
    createCompositeFit(
      () => box,
      () => surface,
      room
    );
    return { limit: room, dispose: stop };
  });
  try {
    flush();
    await Promise.resolve();
    expect(limit()).toBe(390);
    expect(surfaceReads).toBe(1);
    expect(compositeReads).toBe(1);
  } finally {
    dispose();
    fixed.remove();
  }
});

test('createStageRoomFit leaves unsized stages unsettled until board dimensions arrive', async () => {
  const { fixed, stage, box, surface } = buildFixedStageElements(false);
  let boardWidth = 0;
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 480 },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: () => boardWidth },
    offsetHeight: { get: () => boardWidth },
    scrollHeight: { get: () => boardWidth },
  });
  surface.getBoundingClientRect = () =>
    new DOMRect(0, 0, boardWidth, boardWidth);
  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    ),
    dispose: stop,
  }));
  try {
    flush();
    await Promise.resolve();
    expect(limit()).toBeUndefined();

    boardWidth = 390;
    window.dispatchEvent(new (eventConstructor(window))('resize'));
    flush();
    expect(limit()).toBe(390);
  } finally {
    dispose();
    fixed.remove();
  }
});

test('createViewportSquareFit settles in one initial pass on mount without redundant layout reads', async () => {
  const stage = document.createElement('div');
  const region = document.createElement('div');
  const content = document.createElement('div');
  stage.append(region);
  region.append(content);
  document.body.append(stage);
  const originalWidth = window.innerWidth;
  const originalHeight = window.innerHeight;
  let stageReads = 0;
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: 1024,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: 800,
  });
  stage.getBoundingClientRect = () => {
    stageReads += 1;
    return new DOMRect(0, 64, 600, 640);
  };
  Object.defineProperty(region, 'offsetHeight', { value: 600 });
  Object.defineProperty(content, 'offsetHeight', { value: 600 });
  const { limit, dispose } = createRoot((stop) => ({
    limit: createViewportSquareFit(
      () => stage,
      () => true,
      () => region,
      () => content
    ),
    dispose: stop,
  }));
  try {
    flush();
    await Promise.resolve();
    expect(limit()).toBeGreaterThan(0);
    expect(stageReads).toBe(1);
  } finally {
    dispose();
    stage.remove();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: originalWidth,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: originalHeight,
    });
  }
});

function mountComposite(box: HTMLElement, surface: HTMLElement) {
  return createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => surface
    );
    return stop;
  });
}

test('a burst of board changes that still fit needs one box sample, no child measurements and no zoom writes', async () => {
  const harness = createManualResizeHarness();
  const { fixed, box, surface } = buildFixedStageElements(false);
  const control = document.createElement('button');
  surface.append(control);
  let width = 390;
  const clientWidth = mock(() => width);
  const clientHeight = mock(() => 480);
  const childHeight = mock(() => 44);
  Object.defineProperties(box, {
    clientWidth: { get: clientWidth },
    clientHeight: { get: clientHeight },
    scrollWidth: { value: 370 },
    scrollHeight: { value: 460 },
  });
  Object.defineProperty(control, 'offsetHeight', { get: childHeight });
  const remove = spyOn(surface.style, 'removeProperty');
  const dispose = mountComposite(box, surface);
  try {
    flush();
    await Promise.resolve();
    harness.flushFramesAndResize();
    clientWidth.mockClear();
    clientHeight.mockClear();
    width = 380;
    control.setAttribute('aria-expanded', 'true');
    control.setAttribute('data-layout', 'compact');
    await Promise.resolve();
    harness.flushFrames();
    expect(clientWidth).toHaveBeenCalledTimes(1);
    expect(clientHeight).toHaveBeenCalledTimes(1);
    expect(childHeight).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  } finally {
    dispose();
    remove.mockRestore();
    fixed.remove();
    harness.restore();
  }
});

test('a vertically shrinking composite stays zoomed through resize and hide until disposal', async () => {
  const { fixed, box, surface } = buildFixedStageElements(false);
  let height = 480;
  let reads = 0;
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { get: () => height },
    scrollHeight: {
      get: () => {
        reads++;
        return Math.round(600 * Number(surface.style.zoom || 1));
      },
    },
  });
  Object.defineProperties(surface, {
    scrollWidth: { value: 390 },
    scrollHeight: { value: 600 },
  });
  const resize = () =>
    window.dispatchEvent(new (eventConstructor(window))('resize'));
  const remove = spyOn(surface.style, 'removeProperty');
  const dispose = mountComposite(box, surface);
  try {
    flush();
    await Promise.resolve();
    expect(Number(surface.style.zoom)).toBeCloseTo(479 / 600);
    for (let step = 1; step <= 8; step++) {
      height = 480 - step * 10;
      resize();
      expect(Number(surface.style.zoom)).toBeCloseTo((height - 1) / 600);
    }
    height = 0;
    resize();
    expect(Number(surface.style.zoom)).toBeCloseTo(399 / 600);
    height = 380;
    resize();
    expect(Number(surface.style.zoom)).toBeCloseTo(379 / 600);
    expect(remove).not.toHaveBeenCalled();
    expect(reads).toBe(10);
    surface.setAttribute('data-layout', 'wide');
    await Promise.resolve();
    dispose();
    resize();
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    expect(surface.style.zoom).toBe('');
    expect(reads).toBe(10);
  } finally {
    dispose();
    remove.mockRestore();
    fixed.remove();
  }
});

test('command-bar measuring isolates layout and style to avoid full-document reflow during overflow reads', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../src/game-session-layout/command-bar.module.css'
    ),
    'utf8'
  );
  expect(css).toMatch(
    /\.row\[data-measuring="true"\]\s*\{\s*contain:\s*layout style;/
  );
});
