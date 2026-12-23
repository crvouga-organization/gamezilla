import { expect, test } from 'bun:test';
import { DenseDragExample } from '@libs/numberlink-client-ts/numberlink-drag.example';
import { DENSE_NUMBERLINK } from '@libs/numberlink-client-ts/numberlink-extremes.example';
import {
  connectedPairs,
  createNumberlinkPreview,
} from '@libs/numberlink-shared-ts/numberlink-state';
import type { NumberlinkState } from '@libs/numberlink-shared-ts/numberlink-types';
import { PathPuzzle } from '@pkgs/game-board-ui-client-ts/paths';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  playerFixture,
  renderNumberlink,
  stubBoardGeometry,
} from './numberlink-client-fixture';

function rowPath(row: number, length: number) {
  return {
    pairId: `row-${row}`,
    cells: Array.from({ length }, (_, x) => ({ x, y: row })),
  };
}

// regression: numberlink-dense-drawing-rewrites-every-cell
test('extending a path on the densest board rewrites only the cell it adds', () => {
  const finished = Array.from({ length: 19 }, (_, row) => rowPath(row + 1, 20));
  const [state, setState] = createSignal<NumberlinkState>({
    paths: [...finished, rowPath(0, 5)],
  });
  const view = renderNumberlink(() => (
    <PathPuzzle
      task="inspect"
      joined={connectedPairs(DENSE_NUMBERLINK, state())}
      definition={DENSE_NUMBERLINK}
      state={state()}
    />
  ));
  try {
    const board = view.getByTestId('numberlink-board');
    const before = [...board.querySelectorAll('polyline')];
    const observer = new MutationObserver(() => undefined);
    observer.observe(board, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-label'],
    });
    setState({ paths: [...finished, rowPath(0, 6)] });
    flush();
    const relabelled = observer
      .takeRecords()
      .flatMap((record) =>
        record.type === 'attributes' && record.target instanceof Element
          ? [record.target.getAttribute('aria-label')]
          : []
      );
    observer.disconnect();
    expect(relabelled).toEqual(['F1: path 1, unfinished']);
    const after = [...board.querySelectorAll('polyline')];
    expect(after.length).toBe(before.length);
    expect(after.every((node, index) => node === before[index])).toBe(true);
  } finally {
    view.unmount();
  }
});

test('cutting across a dense board keeps uncut path references intact and trims only intersected paths', () => {
  const saved: NumberlinkState = {
    paths: Array.from({ length: 19 }, (_, row) => rowPath(row + 1, 20)),
  };
  const preview = createNumberlinkPreview(saved, DENSE_NUMBERLINK);
  const next = preview({
    pairId: 'row-0',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ],
  });
  expect(next.paths.find((p) => p.pairId === 'row-1')?.cells).toHaveLength(2);
  expect(next.paths.find((p) => p.pairId === 'row-2')?.cells).toHaveLength(2);
  for (let row = 3; row <= 19; row++) {
    expect(next.paths.find((p) => p.pairId === `row-${row}`)).toBe(
      saved.paths[row - 1]
    );
  }
});

test('canvas drag draws live moves without SVG mutations and restores cleanly on release or cancel', () => {
  const calls: string[] = [];
  const fakeCtx = {
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    setTransform: () => calls.push('setTransform'),
    clearRect: () => calls.push('clearRect'),
    beginPath: () => calls.push('beginPath'),
    moveTo: () => calls.push('moveTo'),
    lineTo: () => calls.push('lineTo'),
    arc: () => calls.push('arc'),
    fill: () => calls.push('fill'),
    stroke: () => calls.push('stroke'),
    setLineDash: () => calls.push('setLineDash'),
  };
  const proto = HTMLCanvasElement.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, 'getContext');
  Object.defineProperty(proto, 'getContext', {
    configurable: true,
    value: (type: string) => (type === '2d' ? fakeCtx : null),
  });
  try {
    const f = playerFixture();
    try {
      f.pointer('pointerdown', 0);
      expect(f.board.getAttribute('data-canvas-drag')).toBe('active');
      const observer = new MutationObserver(() => undefined);
      observer.observe(f.board, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['points', 'aria-label'],
      });
      f.pointer('pointermove', 1);
      expect(observer.takeRecords()).toEqual([]);
      observer.disconnect();
      expect(calls).toContain('stroke');
      f.pointer('pointerup', 2);
      expect(f.board.hasAttribute('data-canvas-drag')).toBe(false);
      expect(f.actions).toHaveLength(1);
      expect(
        f.board.querySelector('[data-path="pair-1"]')?.getAttribute('points')
      ).toBe('50,50 150,50 250,50');
    } finally {
      f.view.unmount();
    }
  } finally {
    if (original) Object.defineProperty(proto, 'getContext', original);
  }
});

function captureNativeStrokeBridge() {
  const packets: string[] = [];
  const onBoard = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('board' in detail)) return;
    const { board } = detail;
    if (!(board instanceof HTMLElement)) return;
    event.preventDefault();
    board.setAttribute('data-native-stroke', '');
    board.setAttribute('data-defer-labels', '');
  };
  const onStroke = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('vertices' in detail))
      return;
    if (typeof detail.vertices !== 'string') return;
    event.preventDefault();
    packets.push(detail.vertices);
  };
  document.addEventListener('drawingboard', onBoard);
  document.addEventListener('drawingstroke', onStroke);
  return {
    packets,
    stop() {
      document.removeEventListener('drawingboard', onBoard);
      document.removeEventListener('drawingstroke', onStroke);
    },
  };
}

function sendRowTouch(board: HTMLElement, type: string, col: number) {
  const pitch = 600 / 20;
  fireEvent(
    board,
    new PointerEvent(type, {
      pointerId: 1,
      isPrimary: true,
      pointerType: 'touch',
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: (col + 0.5) * pitch,
      clientY: 0.5 * pitch,
    })
  );
}

test('DenseDragExample keeps the native Android reserved stroke active across 162 column-18 reversals', () => {
  const bridge = captureNativeStrokeBridge();
  const view = renderNumberlink(() => <DenseDragExample />);
  try {
    const board = view.getByTestId('numberlink-board');
    stubBoardGeometry(board, 600);
    sendRowTouch(board, 'pointerdown', 0);
    for (let i = 1; i <= 162; i++) {
      sendRowTouch(board, 'pointermove', 18 - Math.abs((i % 36) - 18));
    }
    const line = board.querySelector<SVGPolylineElement>('[data-path="row-0"]');
    const layer = line?.ownerSVGElement;
    expect(bridge.packets[0]).toBe(
      `pair,0,19|${Array.from({ length: 19 }, (_, col) => col).join(',')}`
    );
    expect(bridge.packets).not.toContain('');
    expect(bridge.packets.length).toBe(163);
    expect(line?.hasAttribute('data-direct')).toBe(true);
    expect(board.hasAttribute('data-native-pair')).toBe(true);
    expect(layer?.hasAttribute('data-buffered')).toBe(true);
    expect(layer?.getAttribute('visibility')).toBe('hidden');
    layer?.dispatchEvent(new Event('drawingrestore'));
    expect(line?.getAttribute('points')).toBe('50,50 1850,50');
    sendRowTouch(board, 'pointerup', 18);
  } finally {
    view.unmount();
    bridge.stop();
  }
});
