import { expect, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { createRoot, flush } from 'solid-js';
import { createStageRoomFit } from '../src/game-board-stage/room-fit';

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
  const origSetProperty = stage.style.setProperty.bind(stage.style);
  stage.style.setProperty = (prop, value, priority) => {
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
