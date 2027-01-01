import { expect, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { compositeScale } from '@product/game-stage-fit-client/composite-scale';
import { createRoot, flush } from 'solid-js';
import {
  boardRoomFit,
  boardRoomLimit,
  createBoardRoomFitter,
  createStageRoomFit,
} from '../src/game-board-stage/room-fit';

// regression: chess-fixed-stage-board-below-playable
test('a chess board in a 320 x 640 room stays large enough to take moves', () => {
  expect(
    boardRoomLimit({
      width: 320,
      height: 393,
      chrome: 120,
      boardWidth: 320,
      boardHeight: 456,
    })
  ).toBeGreaterThanOrEqual(196 + 2 * 2);
});

// regression: quoridor-fixed-stage-narrows-precision-board
test('a board whose tools wrap when narrowed keeps its width', () => {
  const quoridor = {
    width: 390,
    height: 589,
    chrome: 160,
    boardWidth: 390,
    boardHeight: 477,
  };
  const measured = new Map([
    [350, 464],
    [323, 485],
  ]);
  const heightAt = (width: number) => {
    const height = measured.get(width);
    if (height === undefined) throw new Error(`unmeasured ${width}`);
    return height;
  };
  expect(boardRoomLimit(quoridor)).toBe(350);
  expect(boardRoomFit({ ...quoridor, heightAt })).toBeUndefined();
});

test('a board that redraws in the same room is not laid out again', () => {
  const fit = createBoardRoomFitter();
  const room = {
    width: 320,
    height: 360,
    chrome: 51,
    boardWidth: 320,
    boardHeight: 431,
  };
  let tries = 0;
  const heightAt = (width: number) => {
    tries++;
    return Math.round(width * 1.21 + 44);
  };
  const first = fit({ ...room, heightAt });
  const measured = tries;
  expect(measured).toBeGreaterThan(0);
  expect(fit({ ...room, heightAt })).toEqual(first);
  expect(tries).toBe(measured);
  fit({ ...room, height: 340, heightAt });
  expect(tries).toBeGreaterThan(measured);
});

test('a square board with fixed guidance converges after a sample and a verification', () => {
  const probes: number[] = [];
  const room = {
    width: 480,
    height: 360,
    chrome: 0,
    boardWidth: 480,
    boardHeight: 600,
    allowWrappedChrome: true,
  };
  const fit = boardRoomFit({
    ...room,
    heightAt: (width) => {
      probes.push(width);
      return width + 120;
    },
  });
  expect(fit).toBe(240);
  expect(probes).toEqual([288, 240]);

  const wrapped = boardRoomFit({
    ...room,
    heightAt: (width) => width + (width < 250 ? 144 : 120),
  });
  expect(wrapped).toBe(216);
});

// regression: full-disc-board-fit-gives-up
test('a board a pixel narrower at the same height still narrows to fit', () => {
  const room = {
    width: 390,
    height: 504,
    chrome: 160,
    boardWidth: 390,
    boardHeight: 399,
    smallest: 128,
  };
  const measured = new Map([
    [336, 353],
    [326, 345],
    [325, 345],
    [323, 341],
    [322, 341],
  ]);
  const heightAt = (width: number) => {
    const height = measured.get(width);
    if (height === undefined) throw new Error(`unmeasured ${width}`);
    return height;
  };
  expect(boardRoomFit({ ...room, heightAt })).toBe(323);
  const almost = { ...room, boardWidth: 327, boardHeight: 345 };
  expect(boardRoomFit({ ...almost, heightAt })).toBe(322);
});

// regression: board-jumps-while-a-game-opens
test('a board with fixed edges has its size after two tries, before it is first drawn', () => {
  const tried: number[] = [];
  const connectFour = {
    width: 320,
    height: 217,
    chrome: 0,
    boardWidth: 320,
    boardHeight: 288.5,
    smallest: 1,
    heightAt: (width: number) => {
      tried.push(width);
      return 32.5 + 0.8 * width;
    },
  };
  expect(createBoardRoomFitter()(connectFour, 2)).toEqual({
    settled: true,
    limit: 230,
  });
  expect(tried).toEqual([240, 230]);
});

// regression: square-board-a-pixel-short-is-clipped
test('a square board a pixel short of its room takes the pixel, so centring leaves no half', () => {
  expect(
    boardRoomLimit({
      width: 879,
      height: 730,
      chrome: 0,
      boardWidth: 729,
      boardHeight: 729,
    })
  ).toBe(730);
});

test('a composite board fits its rack and hand without enlarging a smaller board', () => {
  expect(compositeScale(382, 372, 382, 515)).toBeCloseTo(371 / 515);
  expect(compositeScale(382, 372, 460, 320)).toBeCloseTo(381 / 460);
  expect(compositeScale(382, 372, 330, 350)).toBe(1);
  expect(compositeScale(0, 0, 382, 515)).toBe(1);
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

function attachFixedStage(): {
  readonly stage: HTMLDivElement;
  readonly box: HTMLDivElement;
  readonly surface: HTMLDivElement;
  readonly fixed: HTMLDivElement;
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
  return { stage, box, surface, fixed };
}

function mountProportionalProbeBoard(): {
  readonly stage: HTMLDivElement;
  readonly box: HTMLDivElement;
  readonly surface: HTMLDivElement;
  readonly fixed: HTMLDivElement;
  readonly probes: () => number;
  readonly forcedReads: () => number;
} {
  const { stage, box, surface, fixed } = attachFixedStage();
  let boardSize = 480;
  let dirty = false;
  let forcedReads = 0;
  let probes = 0;
  const origSetProperty = stage.style.setProperty.bind(stage.style);
  stage.style.setProperty = (prop, value, priority) => {
    if (prop === '--game-board-room') {
      const parsed = Number.parseFloat(value ?? '');
      if (Number.isFinite(parsed)) boardSize = parsed;
      probes += 1;
      dirty = true;
    }
    origSetProperty(prop, value, priority);
  };
  const readLayout = <T>(value: T): T => {
    if (dirty) {
      forcedReads += 1;
      dirty = false;
    }
    return value;
  };
  Object.defineProperties(box, {
    clientWidth: { value: 480 },
    clientHeight: { value: 360 },
  });
  Object.defineProperties(surface, {
    offsetWidth: { get: () => readLayout(boardSize) },
    offsetHeight: { get: () => readLayout(boardSize) },
    scrollHeight: { get: () => readLayout(boardSize) },
  });
  surface.getBoundingClientRect = () =>
    new DOMRect(0, 0, readLayout(boardSize), readLayout(boardSize));
  return {
    stage,
    box,
    surface,
    fixed,
    probes: () => probes,
    forcedReads: () => forcedReads,
  };
}

test('a proportional board fit probes layout at most twice and does not re-probe an unchanged room', () => {
  const board = mountProportionalProbeBoard();
  const { limit, dispose } = createRoot((stop) => ({
    limit: createStageRoomFit(
      () => board.stage,
      () => board.box,
      () => board.surface
    ),
    dispose: stop,
  }));
  try {
    const WindowEvent = eventConstructor(window);
    flush();
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(limit()).toBe(360);
    expect(board.forcedReads()).toBeLessThanOrEqual(2);
    const afterFirst = {
      probes: board.probes(),
      forcedReads: board.forcedReads(),
    };
    window.dispatchEvent(new WindowEvent('resize'));
    flush();
    expect(limit()).toBe(360);
    expect(board.probes()).toBe(afterFirst.probes);
    expect(board.forcedReads()).toBe(afterFirst.forcedReads);
  } finally {
    dispose();
    board.fixed.remove();
  }
});

function mountMeasuredBoard(board: {
  readonly room: number;
  readonly drawing: (width: number) => number;
  readonly around: (width: number) => number;
}): {
  readonly limit: () => number | undefined;
  readonly tried: readonly number[];
  readonly remove: () => void;
} {
  const { stage, box, surface, fixed } = attachFixedStage();
  stage.parentElement?.style.setProperty('--game-board-smallest', '1px');
  const drawing = document.createElement('div');
  drawing.setAttribute('data-board-drawing', '');
  surface.append(document.createElement('div'), drawing);
  let width = 390;
  const tried: number[] = [];
  const setProperty = stage.style.setProperty.bind(stage.style);
  stage.style.setProperty = (name, value, priority) => {
    const next = Number.parseFloat(value ?? '');
    if (name === '--game-board-room' && Number.isFinite(next)) {
      width = next;
      tried.push(next);
    }
    setProperty(name, value, priority);
  };
  const drawn = () => board.drawing(width);
  const whole = () => drawn() + board.around(width);
  Object.defineProperties(box, {
    clientWidth: { value: 390 },
    clientHeight: { value: board.room },
  });
  for (const [element, height] of [
    [drawing, drawn],
    [surface, whole],
  ] as const) {
    Object.defineProperties(element, {
      offsetWidth: { get: () => width },
      offsetHeight: { get: () => Math.round(height()) },
      scrollHeight: { get: () => Math.round(height()) },
    });
    element.getBoundingClientRect = () => new DOMRect(0, 0, width, height());
  }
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
    tried,
    remove: () => {
      dispose();
      fixed.remove();
    },
  };
}

// regression: pop-out-lesson-loses-its-buttons
test('only the board makes room for the buttons above and below it', () => {
  for (const { around, limit, tried } of [
    { around: () => 88, limit: 220, tried: [221, 220] },
    {
      around: (width: number) => (width < 321 ? 140 : 88),
      limit: 159,
      tried: [221, 159],
    },
  ]) {
    const lesson = mountMeasuredBoard({
      room: 279,
      drawing: (width) => 2.35 + 0.8567 * width,
      around,
    });
    try {
      const WindowEvent = eventConstructor(window);
      flush();
      window.dispatchEvent(new WindowEvent('resize'));
      flush();
      expect(lesson.limit()).toBe(limit);
      expect(lesson.tried.slice(0, 2)).toEqual(tried);
    } finally {
      lesson.remove();
    }
  }
});

test('a board that fits keeps its width when its room is measured again', () => {
  for (const { full, fitted, height } of [
    { full: 414, fitted: 324, height: 341 },
    { full: 460, fitted: 291, height: 330 },
  ]) {
    const heightAt = (width: number) => {
      if (width === 390) return full;
      return width <= fitted ? height : 350;
    };
    const board = mountMeasuredBoard({
      room: 344,
      drawing: heightAt,
      around: () => 0,
    });
    try {
      const WindowEvent = eventConstructor(window);
      for (let measured = 0; measured < 3; measured++) {
        flush();
        window.dispatchEvent(new WindowEvent('resize'));
        flush();
        expect(board.limit()).toBe(fitted);
      }
      expect(board.tried).toEqual([fitted]);
    } finally {
      board.remove();
    }
  }
});
