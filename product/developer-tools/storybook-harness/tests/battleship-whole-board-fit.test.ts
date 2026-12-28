import { expect, spyOn, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import {
  createWholeBoardFit,
  smallestWholeBoard,
  wholeBoardFit,
} from '@product/game-board-ui-client/battleship-target-layout';
import { createRoot, flush } from 'solid-js';

function box(width: number, height: number): DOMRect {
  return new DOMRect(0, 0, width, height);
}

function fixedStage(roomHeight = 534, roomWidth = 1180) {
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const region = document.createElement('div');
  const content = document.createElement('div');
  const whole = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  region.setAttribute('data-game-board', '');
  content.setAttribute('data-game-board-content', '');
  cell.style.setProperty('--game-stage-room', '1');
  cell.append(stage);
  stage.append(region);
  region.append(content);
  content.append(whole);
  Object.defineProperty(region, 'clientHeight', { value: roomHeight });
  region.getBoundingClientRect = () => box(roomWidth, roomHeight);
  const width = () =>
    Math.min(
      570,
      Number.parseFloat(whole.style.getPropertyValue('--whole-board-fit')) ||
        444
    );
  const drawn = () => width() + 0.125 + 108;
  whole.getBoundingClientRect = () => box(width(), width() + 0.125);
  const aim = document.createElement('button');
  aim.setAttribute('data-cell', 'A1');
  aim.getBoundingClientRect = () =>
    box((width() - 28) / 10, (width() - 28) / 10);
  whole.append(aim);
  content.getBoundingClientRect = () => box(1180, drawn());
  Object.defineProperty(content, 'scrollHeight', {
    configurable: true,
    get: () => Math.ceil(drawn()),
  });
  document.body.append(cell);
  return { cell, whole, drawn };
}

// regression: battleship-desktop-fire-below-fold
test('a whole board takes the height its fixed stage holds, so Fire stays in the room', async () => {
  const { cell, whole, drawn } = fixedStage();
  const owned = createRoot((dispose) => ({
    dispose,
    fit: createWholeBoardFit(() => whole),
  }));
  try {
    flush();
    await Promise.resolve();
    const fit = owned.fit();
    expect(fit).toBe(425);
    whole.style.setProperty('--whole-board-fit', `${fit}px`);
    expect(drawn()).toBeLessThanOrEqual(534);
    window.dispatchEvent(new (eventConstructor(window))('resize'));
    flush();
    expect(owned.fit()).toBe(fit);
  } finally {
    owned.dispose();
    cell.remove();
  }
});

// regression: nightly-battleship-short-phone-replay-controls-hidden
test('a short replay fits the board down to compact cells and lets the review stack scroll', async () => {
  const { cell, whole } = fixedStage(380, 320);
  const content = cell.querySelector('[data-game-board-content]');
  if (!(content instanceof HTMLElement)) throw new Error('Missing fixed stage');
  const stack = document.createElement('div');
  stack.setAttribute('data-component', 'StackVertical');
  content.append(stack);
  stack.append(whole);
  whole.dataset['finished'] = 'true';
  content.getBoundingClientRect = () => box(320, 380);
  Object.defineProperty(content, 'scrollHeight', {
    configurable: true,
    get: () => 380,
  });
  Object.defineProperty(stack, 'scrollHeight', {
    configurable: true,
    get: () => 784,
  });
  whole.getBoundingClientRect = () => box(320, 350);
  const shot = whole.querySelector('[data-cell]');
  if (!shot) throw new Error('Missing shot');
  shot.getBoundingClientRect = () => box(30.8, 30.8);
  const owned = createRoot((dispose) => ({
    dispose,
    fit: createWholeBoardFit(() => whole),
  }));
  try {
    flush();
    await Promise.resolve();
    expect(owned.fit()).toBe(263);
  } finally {
    owned.dispose();
    cell.remove();
  }
});

test('a whole board outside a fixed stage keeps its window-based size', async () => {
  const { cell, whole } = fixedStage();
  cell.style.setProperty('--game-stage-room', '0');
  const owned = createRoot((dispose) => ({
    dispose,
    fit: createWholeBoardFit(() => whole),
  }));
  try {
    flush();
    await Promise.resolve();
    expect(owned.fit()).toBeUndefined();
  } finally {
    owned.dispose();
    cell.remove();
  }
});

test('spare room grows the board, overflow shrinks it, never below readable', () => {
  expect(
    wholeBoardFit({ boardWidth: 444, contentHeight: 452.125, roomHeight: 534 })
  ).toBe(525);
  expect(
    wholeBoardFit({ boardWidth: 444, contentHeight: 552.125, roomHeight: 534 })
  ).toBe(425);
  expect(
    wholeBoardFit({ boardWidth: 200, contentHeight: 500, roomHeight: 100 })
  ).toBe(160);
  expect(
    wholeBoardFit({ boardWidth: 0, contentHeight: 500, roomHeight: 534 })
  ).toBeUndefined();
});

test('a whole board never narrows its cells below aiming size to fit a short room', () => {
  const smallest = smallestWholeBoard({ boardWidth: 400, cellWidth: 37.2 });
  expect(smallest).toBe(349);
  expect(
    wholeBoardFit({
      boardWidth: 400,
      contentHeight: 556,
      roomHeight: 490,
      smallest,
    })
  ).toBe(349);
  expect(smallestWholeBoard({ boardWidth: 400, cellWidth: 0 })).toBe(160);
});

test('an arcade board reserves the measured edges and 25 pixels per target', () => {
  expect(
    smallestWholeBoard({ boardWidth: 400, cellWidth: 37.2, compact: true })
  ).toBe(279);
});

test('two vertically stacked boards split vertical overflow and spare room equally', () => {
  expect(
    wholeBoardFit({
      boardWidth: 445.5,
      contentHeight: 1085,
      roomHeight: 1083,
      stacked: 2,
    })
  ).toBe(444);
  expect(
    wholeBoardFit({
      boardWidth: 400,
      contentHeight: 994,
      roomHeight: 1083,
      stacked: 2,
    })
  ).toBe(444);
  expect(
    wholeBoardFit({
      boardWidth: 444,
      contentHeight: 1082,
      roomHeight: 1083,
      stacked: 2,
    })
  ).toBe(444);
});

function stackedFixedStage() {
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const region = document.createElement('div');
  const content = document.createElement('div');
  const pair = document.createElement('div');
  const firstPanel = document.createElement('section');
  const secondPanel = document.createElement('section');
  const firstWhole = document.createElement('div');
  const secondWhole = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  region.setAttribute('data-game-board', '');
  content.setAttribute('data-game-board-content', '');
  pair.setAttribute('data-side-by-side', 'wide');
  firstPanel.setAttribute('data-panel', 'own');
  secondPanel.setAttribute('data-panel', 'target');
  firstWhole.setAttribute('data-board-fits', 'itself');
  secondWhole.setAttribute('data-board-fits', 'itself');
  cell.style.setProperty('--game-stage-room', '1');
  firstPanel.append(firstWhole);
  secondPanel.append(secondWhole);
  pair.append(firstPanel, secondPanel);
  content.append(pair);
  region.append(content);
  stage.append(region);
  cell.append(stage);
  Object.defineProperty(region, 'clientHeight', { value: 1083 });
  region.getBoundingClientRect = () => box(776, 1083);
  const currentFit = (el: HTMLElement) =>
    Number.parseFloat(el.style.getPropertyValue('--whole-board-fit')) ||
    Number.parseFloat(pair.style.getPropertyValue('--whole-board-fit')) ||
    445;
  const panelChrome = 64;
  const actionsChrome = 60;
  firstPanel.getBoundingClientRect = () =>
    new DOMRect(0, 0, 776, currentFit(firstWhole) + panelChrome);
  secondPanel.getBoundingClientRect = () =>
    new DOMRect(
      0,
      currentFit(firstWhole) + panelChrome + 12,
      776,
      currentFit(secondWhole) + panelChrome
    );
  firstWhole.getBoundingClientRect = () =>
    box(currentFit(firstWhole), currentFit(firstWhole));
  secondWhole.getBoundingClientRect = () =>
    box(currentFit(secondWhole), currentFit(secondWhole));
  const drawn = () =>
    currentFit(firstWhole) +
    currentFit(secondWhole) +
    panelChrome * 2 +
    12 +
    actionsChrome;
  content.getBoundingClientRect = () => box(776, drawn());
  Object.defineProperty(content, 'scrollHeight', {
    get: () => Math.ceil(drawn()),
  });
  document.body.append(cell);
  return { cell, pair, firstWhole, secondWhole, drawn };
}

test('vertically stacked paired boards share one equal fit that fills a tall fixed stage', async () => {
  const { cell, pair, firstWhole, secondWhole, drawn } = stackedFixedStage();
  const owned = createRoot((dispose) => ({
    dispose,
    first: createWholeBoardFit(() => firstWhole),
    second: createWholeBoardFit(() => secondWhole),
  }));
  try {
    flush();
    await Promise.resolve();
    expect(owned.first()).toBe(441);
    expect(owned.second()).toBe(441);
    expect(pair.style.getPropertyValue('--whole-board-fit')).toBe('441px');
    expect(drawn()).toBeLessThanOrEqual(1083);
  } finally {
    owned.dispose();
    cell.remove();
  }
});

test('BattleshipWholeBoard settles in one pass on mount and steadyFit stops a 1px bounce on mutation settle', async () => {
  const { cell, whole } = fixedStage();
  let owned: ReturnType<typeof createWholeBoardFit> | undefined;
  let dispose: (() => void) | undefined;
  const frames: FrameRequestCallback[] = [];
  const rafSpy = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (cb) => frames.push(cb)
  );
  const cancelSpy = spyOn(window, 'cancelAnimationFrame').mockImplementation(
    () => undefined
  );
  try {
    const content = whole.parentElement;
    if (!content) throw new Error('Missing board content');
    let passes = 0;
    const heightForPass = () => (passes === 1 ? 552.125 : 551.125);
    content.getBoundingClientRect = () => {
      passes += 1;
      return box(1180, heightForPass());
    };
    Object.defineProperty(content, 'scrollHeight', {
      configurable: true,
      get: () => Math.ceil(heightForPass()),
    });
    createRoot((stop) => {
      dispose = stop;
      owned = createWholeBoardFit(() => whole);
    });
    flush();
    await Promise.resolve();
    expect(owned?.()).toBe(425);
    expect(passes).toBe(1);

    whole.dataset['finished'] = 'true';
    await Promise.resolve();
    for (const cb of frames.splice(0)) cb(0);
    expect(owned?.()).toBe(425);
    expect(passes).toBe(2);
  } finally {
    dispose?.();
    cell.remove();
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  }
});

function singlePanelPairedStage() {
  const cell = document.createElement('div');
  const stage = document.createElement('div');
  const region = document.createElement('div');
  const content = document.createElement('div');
  const pair = document.createElement('div');
  const ownPanel = document.createElement('section');
  const targetPanel = document.createElement('section');
  const ownWhole = document.createElement('div');
  const targetWhole = document.createElement('div');
  stage.setAttribute('data-game-board-stage', '');
  region.setAttribute('data-game-board', '');
  content.setAttribute('data-game-board-content', '');
  pair.setAttribute('data-side-by-side', 'wide');
  ownPanel.setAttribute('data-panel', 'own');
  targetPanel.setAttribute('data-panel', 'target');
  ownWhole.setAttribute('data-board-fits', 'itself');
  targetWhole.setAttribute('data-board-fits', 'itself');
  cell.style.setProperty('--game-stage-room', '1');
  ownPanel.append(ownWhole);
  targetPanel.append(targetWhole);
  pair.append(ownPanel, targetPanel);
  content.append(pair);
  region.append(content);
  stage.append(region);
  cell.append(stage);
  document.body.append(cell);

  let shown: 'target' | 'own' = 'target';
  Object.defineProperty(region, 'clientHeight', { value: 480 });
  region.getBoundingClientRect = () => box(390, 480);
  const currentFit = () =>
    Number.parseFloat(pair.style.getPropertyValue('--whole-board-fit')) || 390;
  ownPanel.getBoundingClientRect = () =>
    shown === 'own' ? box(390, currentFit() + 101) : box(0, 0);
  targetPanel.getBoundingClientRect = () =>
    shown === 'target' ? box(390, currentFit() + 106) : box(0, 0);
  ownWhole.getBoundingClientRect = () =>
    shown === 'own' ? box(currentFit(), currentFit()) : box(0, 0);
  targetWhole.getBoundingClientRect = () =>
    shown === 'target' ? box(currentFit(), currentFit()) : box(0, 0);
  const drawn = () => currentFit() + (shown === 'target' ? 106 : 101);
  content.getBoundingClientRect = () => box(390, drawn());
  Object.defineProperty(content, 'scrollHeight', {
    configurable: true,
    get: () => Math.ceil(drawn()),
  });
  return {
    cell,
    pair,
    ownWhole,
    targetWhole,
    show: (panel: 'target' | 'own') => {
      shown = panel;
    },
  };
}

test('paired single-panel BattleshipWholeBoard keeps the shared pair fit across panel switches instead of growing post-paint', async () => {
  const fixture = singlePanelPairedStage();
  const owned = createRoot((dispose) => ({
    dispose,
    own: createWholeBoardFit(() => fixture.ownWhole),
    target: createWholeBoardFit(() => fixture.targetWhole),
  }));
  try {
    flush();
    await Promise.resolve();
    expect(owned.target()).toBe(374);
    expect(fixture.pair.style.getPropertyValue('--whole-board-fit')).toBe(
      '374px'
    );

    fixture.show('own');
    window.dispatchEvent(new (eventConstructor(window))('resize'));
    flush();
    expect(owned.own()).toBe(374);
    expect(fixture.pair.style.getPropertyValue('--whole-board-fit')).toBe(
      '374px'
    );
  } finally {
    owned.dispose();
    fixture.cell.remove();
  }
});

test('hidden paired BattleshipWholeBoard settles in the initial microtask without forcing an animation-frame re-settle', async () => {
  const fixture = singlePanelPairedStage();
  fixture.ownWhole.parentElement?.setAttribute('data-shown', 'false');
  fixture.targetWhole.parentElement?.setAttribute('data-shown', 'true');
  const frames: FrameRequestCallback[] = [];
  const rafSpy = spyOn(window, 'requestAnimationFrame').mockImplementation(
    (cb) => frames.push(cb)
  );
  const cancelSpy = spyOn(window, 'cancelAnimationFrame').mockImplementation(
    () => undefined
  );
  let targetReads = 0;
  const originalRect = fixture.targetWhole.getBoundingClientRect.bind(
    fixture.targetWhole
  );
  fixture.targetWhole.getBoundingClientRect = () => {
    targetReads += 1;
    return originalRect();
  };
  const owned = createRoot((dispose) => ({
    dispose,
    own: createWholeBoardFit(() => fixture.ownWhole),
    target: createWholeBoardFit(() => fixture.targetWhole),
  }));
  try {
    flush();
    await Promise.resolve();
    const afterMicrotask = targetReads;
    expect(owned.target()).toBe(374);
    expect(owned.own()).toBeUndefined();
    expect(afterMicrotask).toBeGreaterThan(0);

    for (const cb of frames.splice(0)) cb(0);
    expect(targetReads).toBe(afterMicrotask);
  } finally {
    owned.dispose();
    fixture.cell.remove();
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  }
});
