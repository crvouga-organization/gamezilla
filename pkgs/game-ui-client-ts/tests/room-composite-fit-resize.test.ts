import { expect, test } from 'bun:test';
import { eventConstructor } from '@pkgs/bun-test-solid-client-ts/native-event';
import { settleBeforePaint } from '@pkgs/ui-root-client-ts/observe-element-resize';
import { createRoot, flush } from 'solid-js';
import { createStageRoomFit } from '../src/game-board-stage/room-fit';
import { createCompositeFit } from '../src/game-board-stage/viewport-fit';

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
