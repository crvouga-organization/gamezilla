// @io-wall-ok platform
import { Capacitor, registerPlugin } from '@capacitor/core';

type DrawingInput = {
  beginStroke(): Promise<void>;
  setBounds(bounds: {
    generation: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
  }): Promise<void>;
};

function strokeColors() {
  const ctx =
    typeof OffscreenCanvas === 'undefined'
      ? undefined
      : new OffscreenCanvas(1, 1).getContext('2d', {
          willReadFrequently: true,
        });
  const cache = new Map<string, number>();
  return (value: string) => {
    const cached = cache.get(value);
    if (cached !== undefined) return cached;
    if (!ctx) return undefined;
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    const rgb = (r << 16) | (g << 8) | b;
    cache.set(value, rgb);
    return rgb;
  };
}

function prepareStroke(
  board: HTMLElement,
  port: MessagePort,
  resolveColor: ReturnType<typeof strokeColors>
) {
  const endpoint = board.querySelector(
    '[data-connected="false"] [data-shape="ring"]'
  );
  if (!endpoint) return;
  const ink = resolveColor(getComputedStyle(endpoint).borderTopColor);
  const outline = resolveColor(getComputedStyle(board).color);
  if (ink !== undefined && outline !== undefined)
    port.postMessage(['prepare', ink, outline].join(';'));
}

function updateLabels(board: HTMLElement, message: unknown) {
  if (message === 'defer-labels') board.setAttribute('data-defer-labels', '');
  else if (message === 'live-labels') {
    board.removeAttribute('data-defer-labels');
    board
      .querySelector('svg[data-buffered]')
      ?.dispatchEvent(new Event('drawingrestore'));
  }
}

type StrokeDetail = {
  readonly color: string;
  readonly border: string;
  readonly width: number;
  readonly height: number;
  readonly vertices: string;
};

type StrokeDispatchState = {
  readonly port: MessagePort;
  readonly resolveThemeColor: (value: string) => number | undefined;
  pending: string | undefined;
};

function formatStrokePacket(
  detail: StrokeDetail,
  resolveThemeColor: (value: string) => number | undefined
): string | null {
  const ink = resolveThemeColor(detail.color);
  const outline = resolveThemeColor(detail.border);
  if (ink === undefined || outline === undefined) return null;
  const { width, height, vertices } = detail;
  return vertices ? [width, height, ink, outline, vertices].join(';') : '';
}

function dispatchStrokePacket(
  state: StrokeDispatchState,
  packet: string,
  vertices: string
): void {
  if (vertices === '' || vertices.startsWith('pair,')) {
    if (state.pending !== undefined && vertices !== '') {
      state.port.postMessage(state.pending);
    }
    state.pending = undefined;
    state.port.postMessage(packet);
    return;
  }
  if (state.pending === undefined) {
    queueMicrotask(() => {
      if (state.pending !== undefined) state.port.postMessage(state.pending);
      state.pending = undefined;
    });
  }
  state.pending = packet;
}

function handleDrawingStrokeEvent(
  event: Event,
  current: HTMLElement | undefined,
  state: StrokeDispatchState
): void {
  if (event.target !== current || !(event instanceof CustomEvent)) return;
  const detail: unknown = event.detail;
  if (!isStroke(detail)) return;
  const packet = formatStrokePacket(detail, state.resolveThemeColor);
  if (packet === null) return;
  dispatchStrokePacket(state, packet, detail.vertices);
  event.preventDefault();
}

function nativeStroke() {
  let current: HTMLElement | undefined;
  let generation = 0;
  let strokeState: StrokeDispatchState | undefined;
  const resolveThemeColor = strokeColors();
  function disconnect() {
    current?.removeAttribute('data-defer-labels');
    current?.removeAttribute('data-native-stroke');
    current?.removeAttribute('data-native-pair');
    const layer = current?.querySelector('svg[data-buffered]');
    layer?.dispatchEvent(new Event('drawingrestore'));
    layer?.removeAttribute('data-buffered');
    if (strokeState !== undefined) {
      strokeState.pending = undefined;
      strokeState.port.close();
      strokeState = undefined;
    }
  }
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.data !== 'drawing-surface-' + generation || !event.ports[0])
      return;
    disconnect();
    const port = event.ports[0];
    strokeState = { port, resolveThemeColor, pending: undefined };
    port.onmessage = (reply: MessageEvent<unknown>) => {
      if (reply.target !== strokeState?.port || !current) return;
      if (reply.data === 'fallback') disconnect();
      else updateLabels(current, reply.data);
    };
    if (!current) return;
    current.setAttribute('data-native-stroke', '');
    prepareStroke(current, port, resolveThemeColor);
  });
  document.addEventListener('drawingstroke', (event) => {
    if (strokeState !== undefined) {
      handleDrawingStrokeEvent(event, current, strokeState);
    }
  });
  return (board: HTMLElement | undefined) => {
    disconnect();
    current = board;
    return ++generation;
  };
}

function hasSize(value: unknown): value is { width: number; height: number } {
  return (
    !!value &&
    typeof value === 'object' &&
    'width' in value &&
    typeof value.width === 'number' &&
    'height' in value &&
    typeof value.height === 'number'
  );
}

function isStroke(value: unknown): value is StrokeDetail {
  return (
    hasSize(value) &&
    'vertices' in value &&
    typeof value.vertices === 'string' &&
    'color' in value &&
    typeof value.color === 'string' &&
    'border' in value &&
    typeof value.border === 'string'
  );
}

function trackBoards(drawing: DrawingInput) {
  const bind = nativeStroke();
  const boards = new Set<HTMLElement>();
  function update() {
    const board = [...boards].at(-1);
    const box = board?.getBoundingClientRect();
    const scale = window.devicePixelRatio;
    void drawing
      .setBounds({
        generation: bind(board),
        left: (box?.left ?? 0) * scale,
        top: (box?.top ?? 0) * scale,
        right: (box?.right ?? 0) * scale,
        bottom: (box?.bottom ?? 0) * scale,
      })
      .catch(() => undefined);
  }
  document.addEventListener('drawingboard', (event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('board' in detail)) return;
    const { board } = detail;
    if (!(board instanceof HTMLElement) || !('active' in detail)) return;
    event.preventDefault();
    if (detail.active === true) boards.add(board);
    else boards.delete(board);
    update();
  });
}

if (Capacitor.getPlatform() === 'android') {
  const drawing = registerPlugin<DrawingInput>('DrawingInput');
  trackBoards(drawing);
  document.addEventListener('drawingstart', () => {
    void drawing.beginStroke().catch(() => undefined);
  });
}
