// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { createRoot, flush } from 'solid-js';
import { createStageRoomFit } from '../src/game-board-stage/room-fit';
import { createCompositeFit } from '../src/game-board-stage/viewport-fit';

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
