// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { eventConstructor } from '@pkgs/bun-test-solid-client-ts/native-event';
import { createFitObserver } from '@pkgs/ui-root-client-ts/observe-element-resize';
import { createRoot, flush } from 'solid-js';
import { createStageRoomFit } from '../src/game-board-stage/room-fit';
import {
  createCompositeFit,
  createViewportSquareFit,
} from '../src/game-board-stage/viewport-fit';

test('a self-fitting court bypasses computed style, and replacing it restores ordinary room fitting', async () => {
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  const board = document.createElement('div');
  cell.style.setProperty('--game-stage-room', '1');
  board.setAttribute('data-board-fits', 'itself');
  surface.append(board);
  box.append(surface);
  stage.append(box);
  cell.append(stage);
  document.body.append(cell);
  Object.defineProperty(cell, 'clientHeight', { value: 320 });
  Object.defineProperty(box, 'clientWidth', { value: 480 });
  Object.defineProperty(surface, 'offsetWidth', { value: 480 });
  surface.getBoundingClientRect = () => new DOMRect(0, 0, 480, 320);
  const compute = window.getComputedStyle;
  let reads = 0;
  window.getComputedStyle = (element, pseudo) => {
    if (element === cell) reads++;
    return compute.call(window, element, pseudo);
  };
  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    ),
    dispose: stop,
  }));
  const painted = async () => {
    await Promise.resolve();
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
  };
  try {
    flush();
    board.setAttribute('data-ball-x', '85');
    await painted();
    expect(limit()).toBeUndefined();
    expect(reads).toBe(0);
    board.removeAttribute('data-board-fits');
    await painted();
    flush();
    expect(reads).toBeGreaterThan(0);
    expect(limit()).toBe(480);
    board.setAttribute('data-board-fits', 'itself');
    await painted();
    flush();
    expect(limit()).toBeUndefined();
  } finally {
    dispose();
    window.getComputedStyle = compute;
    cell.remove();
  }
});

test('composite fit waits for WordTileWorkspace to set data-fill before applying zoom', async () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const box = document.createElement('div');
  const content = document.createElement('div');
  const workspace = document.createElement('div');
  workspace.setAttribute('data-word-tile-workspace', '');
  content.append(workspace);
  box.append(content);
  fixed.append(box);
  document.body.append(fixed);
  Object.defineProperty(box, 'clientWidth', { value: 360 });
  Object.defineProperty(box, 'clientHeight', { value: 360 });
  Object.defineProperty(box, 'scrollWidth', { value: 360 });
  Object.defineProperty(box, 'scrollHeight', { value: 600 });
  Object.defineProperty(content, 'scrollWidth', { value: 360 });
  Object.defineProperty(content, 'scrollHeight', { value: 600 });

  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  try {
    flush();
    await Promise.resolve();
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    expect(content.style.zoom).toBe('');
  } finally {
    dispose();
    fixed.remove();
  }
});

test('closing board controls makes the full stage available again without a window resize', async () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const box = document.createElement('div');
  const content = document.createElement('div');
  const toggle = document.createElement('button');
  toggle.setAttribute('aria-expanded', 'true');
  content.append(toggle);
  box.append(content);
  fixed.append(box);
  document.body.append(fixed);
  const height = () =>
    toggle.getAttribute('aria-expanded') === 'true' ? 500 : 340;
  Object.defineProperties(box, {
    clientWidth: { value: 320 },
    clientHeight: { value: 360 },
    scrollWidth: { value: 320 },
    scrollHeight: { get: height },
  });
  Object.defineProperties(content, {
    scrollWidth: { value: 320 },
    scrollHeight: { get: height },
  });
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  const painted = async () => {
    await Promise.resolve();
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
  };
  try {
    flush();
    await painted();
    expect(Number(content.style.zoom)).toBeCloseTo(359 / 500);
    toggle.setAttribute('aria-expanded', 'false');
    await painted();
    expect(content.style.zoom).toBe('');
  } finally {
    dispose();
    fixed.remove();
  }
});

function selfFittingStage(height: () => number, fits: 'itself' | null) {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const box = document.createElement('div');
  const content = document.createElement('div');
  const board = document.createElement('div');
  if (fits !== null) board.setAttribute('data-board-fits', fits);
  content.append(board);
  box.append(content);
  fixed.append(box);
  document.body.append(fixed);
  const drawn = () => Math.round(height() * Number(content.style.zoom || 1));
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 548 },
    scrollWidth: { value: 390 },
    scrollHeight: { get: () => Math.max(548, drawn()) },
  });
  Object.defineProperties(content, {
    scrollWidth: { value: 390 },
    scrollHeight: {
      get: () => Math.max(height(), 548 / Number(content.style.zoom || 1)),
    },
  });
  Object.defineProperties(board, {
    offsetHeight: { get: height },
    scrollHeight: { get: height },
  });
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  return {
    content,
    refit: async () => {
      board.setAttribute('data-layout', String(height()));
      await Promise.resolve();
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
    },
    close: () => {
      dispose();
      fixed.remove();
    },
  };
}

// regression: battleship-radar-board-shrunk-on-a-phone
test('a board that fits itself gets its room back once it has, instead of staying zoomed out', async () => {
  let height = 623;
  const stage = selfFittingStage(() => height, 'itself');
  try {
    flush();
    await stage.refit();
    expect(Number(stage.content.style.zoom)).toBeCloseTo(547 / 623);
    height = 520;
    await stage.refit();
    expect(stage.content.style.zoom).toBe('');
  } finally {
    stage.close();
  }
});

test('a self-fitting board whose rows wrap again at full size settles instead of flickering', async () => {
  let shrunk = 554;
  const zoomed = () => Number(stage.content.style.zoom || 1) < 0.95;
  const stage = selfFittingStage(() => (zoomed() ? shrunk : 623), 'itself');
  try {
    flush();
    await stage.refit();
    const settled = stage.content.style.zoom;
    expect(Number(settled)).toBeCloseTo(547 / 623);
    await stage.refit();
    expect(stage.content.style.zoom).toBe(settled);
    shrunk = 540;
    await stage.refit();
    expect(Number(stage.content.style.zoom)).toBeCloseTo(547 / 623);
  } finally {
    stage.close();
  }
});

// regression: quoridor-board-stays-small-after-a-pass
test('a board that got shorter grows back every time, whatever kind of board it is', async () => {
  let height = 520;
  const stage = selfFittingStage(() => height, null);
  try {
    flush();
    for (let round = 0; round < 3; round++) {
      height = 623;
      await stage.refit();
      expect(Number(stage.content.style.zoom)).toBeCloseTo(547 / 623);
      height = 520;
      await stage.refit();
      expect(stage.content.style.zoom).toBe('');
    }
  } finally {
    stage.close();
  }
});

test('a board that overflows again at full size keeps the scale that fitted', async () => {
  const zoomed = () => Number(stage.content.style.zoom || 1) < 0.95;
  const stage = selfFittingStage(() => (zoomed() ? 554 : 623), null);
  try {
    flush();
    await stage.refit();
    const settled = stage.content.style.zoom;
    expect(Number(settled)).toBeCloseTo(547 / 623);
    await stage.refit();
    await stage.refit();
    expect(stage.content.style.zoom).toBe(settled);
  } finally {
    stage.close();
  }
});

test('attribute, SVG and sr-only frame updates inside a self-fitting stage do not trigger sibling fit reads', async () => {
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const box = document.createElement('div');
  const surface = document.createElement('div');
  const board = document.createElement('div');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const ball = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const sr = document.createElement('p');
  sr.className = 'sr-only';
  board.setAttribute('data-board-fits', 'itself');
  svg.append(ball);
  board.append(svg, sr);
  surface.append(board);
  box.append(surface);
  stage.append(box);
  cell.append(stage);
  document.body.append(cell);

  let siblingReads = 0;
  const siblingObserver = createFitObserver(window, () => {
    siblingReads++;
    return 1;
  });
  const dispose = createRoot((stop) => {
    createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    );
    return stop;
  });
  const painted = async () => {
    await Promise.resolve();
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
  };
  try {
    flush();
    await painted();
    siblingReads = 0;

    stage.setAttribute('data-state', 'playing');
    stage.setAttribute('data-fen', 'pong:frame-2');
    board.setAttribute('data-ball-x', '412');
    ball.setAttribute('cx', '412');
    sr.textContent = 'Ball moved';
    await painted();
    expect(siblingReads).toBe(0);

    board.removeAttribute('data-board-fits');
    await painted();
    expect(siblingReads).toBeGreaterThan(0);
  } finally {
    dispose();
    siblingObserver?.disconnect();
    cell.remove();
  }
});

test('viewport square fit stays idle inside a fixed game stage where room fit owns board width', () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const stage = document.createElement('div');
  fixed.append(stage);
  document.body.append(fixed);
  const previousWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: 1200,
  });
  const { limit, dispose } = createRoot((stop) => ({
    limit: createViewportSquareFit(
      () => stage,
      () => true
    ),
    dispose: stop,
  }));
  try {
    flush();
    expect(limit()).toBeUndefined();
  } finally {
    dispose();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: previousWidth,
    });
    fixed.remove();
  }
});

function mountProportionalFixedStage() {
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

  const boxWidth = 700;
  let boxHeight = 600;
  let boardSize = 650;
  let probeWrites = 0;
  const origSetProperty = stage.style.setProperty.bind(stage.style);
  stage.style.setProperty = (prop, value, priority) => {
    if (prop === '--game-board-room') {
      probeWrites++;
      const parsed = Number.parseFloat(value ?? '');
      if (Number.isFinite(parsed)) boardSize = parsed;
    }
    origSetProperty(prop, value, priority);
  };
  Object.defineProperties(box, {
    clientWidth: { get: () => boxWidth },
    clientHeight: { get: () => boxHeight },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: () => boardSize },
    offsetHeight: { get: () => boardSize },
    scrollHeight: { get: () => boardSize },
  });
  surface.getBoundingClientRect = () => new DOMRect(0, 0, boardSize, boardSize);

  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => stage,
      () => box,
      () => surface
    ),
    dispose: stop,
  }));
  return {
    limit,
    probeWrites: () => probeWrites,
    setBoxHeight: (next: number) => {
      boxHeight = next;
    },
    setBoardSize: (next: number) => {
      boardSize = next;
    },
    close: () => {
      dispose();
      fixed.remove();
    },
  };
}

test('proportional fixed room fit probes once to verify scaling and avoids DOM probes on subsequent resizes', () => {
  const stage = mountProportionalFixedStage();
  try {
    const WindowEvent = eventConstructor(window);
    flush();
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(stage.limit()).toBe(600);
    expect(stage.probeWrites()).toBe(1);

    stage.setBoxHeight(560);
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(stage.limit()).toBe(560);
    expect(stage.probeWrites()).toBe(1);

    stage.setBoardSize(560);
    stage.setBoxHeight(520);
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(stage.limit()).toBe(520);
    expect(stage.probeWrites()).toBe(1);
  } finally {
    stage.close();
  }
});

test('composite fit waits for pending self-fitting boards before zooming and shares one rAF with sibling fit observers', async () => {
  const fixed = document.createElement('div');
  fixed.setAttribute('data-game-fixed', 'true');
  const box = document.createElement('div');
  const content = document.createElement('div');
  const board = document.createElement('div');
  board.setAttribute('data-board-fits', 'itself');
  board.setAttribute('data-board-fit-pending', 'true');
  content.append(board);
  box.append(content);
  fixed.append(box);
  document.body.append(fixed);
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: 480 },
    scrollWidth: { value: 390 },
    scrollHeight: { value: 600 },
  });
  Object.defineProperties(content, {
    scrollWidth: { value: 390 },
    scrollHeight: { value: 600 },
  });

  const originalRaf = window.requestAnimationFrame;
  let rafRequests = 0;
  window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
    rafRequests += 1;
    return originalRaf.call(window, cb);
  };
  let siblingReads = 0;
  const sibling = createFitObserver(window, () => {
    siblingReads += 1;
    return 1;
  });
  const dispose = createRoot((stop) => {
    createCompositeFit(
      () => box,
      () => content
    );
    return stop;
  });
  try {
    flush();
    await Promise.resolve();
    expect(content.style.zoom).toBe('');

    rafRequests = 0;
    siblingReads = 0;
    const child = document.createElement('div');
    content.append(child);
    await Promise.resolve();
    expect(rafRequests).toBe(1);
    await new Promise((resolve) => originalRaf.call(window, resolve));
    expect(siblingReads).toBeGreaterThan(0);
    expect(content.style.zoom).toBe('');
  } finally {
    window.requestAnimationFrame = originalRaf;
    sibling?.disconnect();
    dispose();
    fixed.remove();
  }
});
