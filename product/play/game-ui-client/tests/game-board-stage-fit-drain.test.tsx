import { expect, spyOn, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import {
  type ClockContextValue,
  ClockProvider,
  type FramePort,
} from '@platform/clock-client/solid';
import { render } from '@solidjs/testing-library';
import { createRoot, flush } from 'solid-js';
import { createStageRoomFit } from '../src/game-board-stage/room-fit';
import { createCompositeFit } from '../src/game-board-stage/viewport-fit';

function wrappingHeight(width: number): number {
  if (width <= 324) return 341;
  if (width <= 327) return 345;
  if (width <= 336) return 353;
  return 399;
}

function mountWrappingBoard(): {
  readonly stage: HTMLDivElement;
  readonly box: HTMLDivElement;
  readonly surface: HTMLDivElement;
  readonly fixed: HTMLDivElement;
  readonly probes: () => number;
  readonly boardWidth: () => number;
} {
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

  let boardWidth = 390;
  let probes = 0;
  const origSetProperty = surface.style.setProperty.bind(surface.style);
  surface.style.setProperty = (prop, value, priority) => {
    if (prop === '--game-board-room') {
      const parsed = Number.parseFloat(value ?? '');
      if (Number.isFinite(parsed)) boardWidth = parsed;
      probes += 1;
    }
    origSetProperty(prop, value, priority);
  };
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 344 },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: () => boardWidth },
    offsetHeight: { get: () => wrappingHeight(boardWidth) },
    scrollHeight: { get: () => wrappingHeight(boardWidth) },
  });
  surface.getBoundingClientRect = () =>
    new DOMRect(0, 0, boardWidth, wrappingHeight(boardWidth));
  return {
    stage,
    box,
    surface,
    fixed,
    probes: () => probes,
    boardWidth: () => boardWidth,
  };
}

async function settlePaintTurns(view: Window): Promise<void> {
  for (let frame = 0; frame < 8; frame++) {
    await new Promise((resolve) => view.requestAnimationFrame(resolve));
    await new Promise((resolve) => view.setTimeout(resolve, 0));
  }
}

test('a wrapping board fit probes layout at most twice before paint and still settles', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const board = mountWrappingBoard();
  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => board.stage,
      () => board.box,
      () => board.surface
    ),
    dispose: stop,
  }));
  try {
    flush();
    await Promise.resolve();
    expect(board.probes()).toBeLessThanOrEqual(2);
    await settlePaintTurns(view);
    window.dispatchEvent(new (eventConstructor(window))('resize'));
    flush();
    await Promise.resolve();
    await settlePaintTurns(view);
    const fitted = limit();
    expect(fitted).toBeDefined();
    expect(fitted ?? 390).toBeLessThan(390);
    expect(wrappingHeight(fitted ?? 390)).toBeLessThanOrEqual(344);
    expect(board.probes()).toBeGreaterThan(2);
  } finally {
    dispose();
    board.fixed.remove();
  }
});

function createControlledFrame(onBeforePostPaint: () => void): {
  readonly frame: FramePort;
  readonly paint: () => void;
} {
  let nextId = 0;
  const callbacks = new Map<number, (at: number) => void>();
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (cb) => {
      nextId += 1;
      callbacks.set(nextId, cb);
      return nextId;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
    beforePostPaint: onBeforePostPaint,
  };
  return {
    frame,
    paint: () => {
      for (const cb of [...callbacks.values()]) cb(0);
      callbacks.clear();
    },
  };
}

function createManualClock(): {
  readonly clock: ClockContextValue['clock'];
  readonly timers: ClockContextValue['timers'];
  readonly flushTimers: () => void;
} {
  let nextId = 0;
  const tasks = new Map<number, () => void>();
  return {
    clock: { now: () => 0 },
    timers: {
      setTimeout: (fn) => {
        nextId += 1;
        tasks.set(nextId, fn);
        return nextId;
      },
      clearTimeout: (handle) => {
        if (typeof handle === 'number') tasks.delete(handle);
      },
      setInterval: () => 0,
      clearInterval: () => undefined,
    },
    flushTimers: () => {
      for (const fn of [...tasks.values()]) fn();
      tasks.clear();
    },
  };
}

test('deferred room-fit probes invoke frame.beforePostPaint and pace at most two probes per paint turn', async () => {
  const board = mountWrappingBoard();
  const manual = createManualClock();
  const events: string[] = [];
  const { frame, paint } = createControlledFrame(() =>
    events.push('beforePostPaint')
  );
  let limit: (() => number | undefined) | undefined;
  function Probe() {
    limit = createStageRoomFit(
      () => board.stage,
      () => board.box,
      () => board.surface
    );
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={manual.clock} timers={manual.timers} frame={frame}>
      <Probe />
    </ClockProvider>
  ));
  try {
    flush();
    await Promise.resolve();
    const afterInitial = board.probes();
    expect(afterInitial).toBeLessThanOrEqual(2);
    expect(events).toEqual([]);

    paint();
    manual.flushTimers();
    flush();
    expect(events).toEqual(['beforePostPaint']);
    expect(board.probes() - afterInitial).toBeLessThanOrEqual(2);

    for (let turn = 0; turn < 4; turn++) {
      paint();
      manual.flushTimers();
      flush();
    }
    const fitted = limit?.();
    expect(fitted).toBeDefined();
    expect(wrappingHeight(fitted ?? 390)).toBeLessThanOrEqual(344);
  } finally {
    view.unmount();
    board.fixed.remove();
  }
});

function buildCompositeStageDom() {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const stage = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  const child = document.createElement('div');
  surface.append(child);
  box.append(surface);
  stage.append(box);
  fixed.append(stage);
  document.body.append(fixed);
  let scrollReads = 0;
  const heightForZoom = (z: number) => (z < 0.95 ? 554 : 623);
  const currentZoom = () => Number(surface.style.zoom || 1);
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 548 },
    scrollWidth: { value: 390 },
    scrollHeight: {
      get: () => {
        scrollReads += 1;
        const z = currentZoom();
        return Math.max(548, Math.round(heightForZoom(z) * z));
      },
    },
  });
  Object.defineProperties(surface, {
    scrollWidth: { value: 390 },
    scrollHeight: {
      get: () => {
        const z = currentZoom();
        return Math.max(heightForZoom(z), 548 / z);
      },
    },
  });
  Object.defineProperties(child, {
    offsetHeight: { get: () => heightForZoom(currentZoom()) },
    scrollHeight: { get: () => heightForZoom(currentZoom()) },
  });
  return {
    fixed,
    box,
    surface,
    child,
    reads: () => scrollReads,
    resetReads: () => {
      scrollReads = 0;
    },
  };
}

function mountZoomingComposite() {
  const frames: FrameRequestCallback[] = [];
  const rafSpy = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (cb) => frames.push(cb)
  );
  const cancelSpy = spyOn(window, 'cancelAnimationFrame').mockImplementation(
    () => undefined
  );
  const dom = buildCompositeStageDom();
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => dom.box,
      () => dom.surface
    );
    return stop;
  });
  return {
    surface: dom.surface,
    child: dom.child,
    reads: dom.reads,
    resetReads: dom.resetReads,
    flushFrames: () => {
      for (const cb of frames.splice(0)) cb(0);
    },
    cleanup: () => {
      dispose();
      dom.fixed.remove();
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    },
  };
}

test('composite fit bounds FrameBatch.drain to at most one zoom adjustment per frame and still converges', async () => {
  const composite = mountZoomingComposite();
  try {
    flush();
    await Promise.resolve();
    expect(Number(composite.surface.style.zoom)).toBeCloseTo(547 / 623);

    composite.resetReads();
    composite.child.setAttribute('data-layout', 'updated');
    await Promise.resolve();
    composite.flushFrames();
    expect(composite.reads()).toBe(1);
    expect(Number(composite.surface.style.zoom)).toBeCloseTo(547 / 554);

    composite.resetReads();
    composite.flushFrames();
    expect(composite.reads()).toBe(1);
    expect(Number(composite.surface.style.zoom)).toBeCloseTo(547 / 623);
  } finally {
    composite.cleanup();
  }
});

test('deferred room-fit style updates on the board content do not re-trigger the fit observer in a loop', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const board = mountWrappingBoard();
  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => board.stage,
      () => board.box,
      () => board.surface,
      {
        onLimit: (fit) => {
          if (fit === undefined)
            board.surface.style.removeProperty('--game-board-room');
          else board.surface.style.setProperty('--game-board-room', `${fit}px`);
        },
      }
    ),
    dispose: stop,
  }));
  try {
    flush();
    await Promise.resolve();
    board.stage.append(document.createElement('div'));
    await Promise.resolve();
    await settlePaintTurns(view);
    const settled = limit();
    expect(settled).toBeDefined();
    expect(wrappingHeight(settled ?? 390)).toBeLessThanOrEqual(344);
    const probesAtSettle = board.probes();
    await settlePaintTurns(view);
    expect(board.probes()).toBe(probesAtSettle);
  } finally {
    dispose();
    board.fixed.remove();
  }
});

function routeTrialHeight(width: number): number {
  if (width >= 390) return 710;
  if (width >= 330) return 678;
  if (width >= 300) return 666;
  if (width >= 275) return 650;
  return 680;
}

function mountRefusingBoard() {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  cell.style.setProperty('--game-stage-room', '1');
  box.append(surface);
  stage.append(box);
  cell.append(stage);
  fixed.append(cell);
  document.body.append(fixed);

  let boardWidth = 390;
  let probes = 0;
  const origSetProperty = surface.style.setProperty.bind(surface.style);
  const origRemoveProperty = surface.style.removeProperty.bind(surface.style);
  surface.style.setProperty = (prop, value, priority) => {
    if (prop === '--game-board-room') {
      const parsed = Number.parseFloat(value ?? '');
      boardWidth = Number.isFinite(parsed) ? parsed : 390;
      probes += 1;
    }
    origSetProperty(prop, value, priority);
  };
  surface.style.removeProperty = (prop) => {
    if (prop === '--game-board-room') boardWidth = 390;
    return origRemoveProperty(prop);
  };
  const currentZoom = () => Number(surface.style.zoom || 1);
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 620 },
    scrollWidth: { value: 390 },
    scrollHeight: {
      get: () =>
        Math.max(620, Math.round(routeTrialHeight(boardWidth) * currentZoom())),
    },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: () => boardWidth },
    offsetHeight: { get: () => routeTrialHeight(boardWidth) },
    scrollWidth: { get: () => boardWidth },
    scrollHeight: { get: () => routeTrialHeight(boardWidth) },
  });
  surface.getBoundingClientRect = () =>
    new DOMRect(0, 0, boardWidth, routeTrialHeight(boardWidth));
  return { fixed, stage, box, surface, probes: () => probes };
}

test('deferred room-fit that wraps after two probes never commits intermediate widths and caches full-width refusal', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const board = mountRefusingBoard();
  const committed: (number | undefined)[] = [];
  let latestRoom: number | undefined;
  const { limit, dispose } = createRoot((stop) => {
    const room = createStageRoomFit(
      () => board.stage,
      () => board.box,
      () => board.surface,
      {
        onLimit: (fit) => {
          latestRoom = fit;
          committed.push(fit);
          if (fit === undefined)
            board.surface.style.removeProperty('--game-board-room');
          else board.surface.style.setProperty('--game-board-room', `${fit}px`);
        },
      }
    );
    createCompositeFit(
      () => board.box,
      () => board.surface,
      () => latestRoom
    );
    return { limit: room, dispose: stop };
  });
  try {
    flush();
    await Promise.resolve();
    expect(board.probes()).toBeLessThanOrEqual(2);
    expect(committed.every((fit) => fit === undefined)).toBe(true);
    expect(Number(board.surface.style.zoom)).toBeCloseTo(619 / 710);

    await settlePaintTurns(view);
    expect(limit()).toBeUndefined();
    expect(committed.every((fit) => fit === undefined)).toBe(true);
    expect(board.surface.style.getPropertyValue('--game-board-room')).toBe('');
    expect(Number(board.surface.style.zoom)).toBeCloseTo(619 / 710);

    const settledProbes = board.probes();
    window.dispatchEvent(new (eventConstructor(window))('resize'));
    flush();
    await settlePaintTurns(view);
    expect(board.probes()).toBe(settledProbes);
    expect(limit()).toBeUndefined();
  } finally {
    dispose();
    board.fixed.remove();
  }
});

test('composite fit schedules follow-up frames after a single-pass observer read when zoom still overflows', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const stage = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  box.append(surface);
  stage.append(box);
  fixed.append(stage);
  document.body.append(fixed);
  const currentZoom = () => Number(surface.style.zoom || 1);
  const unzoomedHeight = () => Math.min(390 / currentZoom(), 468) + 204;
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 527 },
    scrollWidth: { value: 390 },
    scrollHeight: { get: () => Math.round(unzoomedHeight() * currentZoom()) },
  });
  Object.defineProperties(surface, {
    scrollWidth: { value: 390 },
    scrollHeight: { get: () => Math.round(unzoomedHeight()) },
  });
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => surface
    );
    return stop;
  });
  try {
    flush();
    await Promise.resolve();
    expect(box.scrollHeight).toBeGreaterThan(527);
    await settlePaintTurns(view);
    expect(box.scrollHeight).toBeLessThanOrEqual(527);
    expect(currentZoom()).toBeCloseTo(526 / 672, 2);
  } finally {
    dispose();
    fixed.remove();
  }
});
