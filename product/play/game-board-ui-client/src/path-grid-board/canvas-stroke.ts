import type { PathGridBoardProps } from '../path-grid-pointer';
import {
  activeBounds,
  type BackgroundPainter,
  type CanvasPalette,
  type DirtyRect,
  drawActivePath,
  drawBackground,
  readCanvasPalette,
} from './canvas-draw';
import type { LiveStroke, LiveStrokeFrame } from './live-stroke';

const MAX_DPR = 3;

type CanvasState = {
  readonly background: ReturnType<typeof createBackground>;
  mode: 'idle' | 'active' | 'all';
  rafId: number;
  pending: LiveStrokeFrame | null;
  palette: CanvasPalette | null;
  buttons: Map<number, HTMLElement> | null;
  lastWidth: number;
  lastHeight: number;
  lastCols: number;
  lastRows: number;
  lastDirty: DirtyRect | null;
  lastConnectedRef: ReadonlySet<string> | null;
  readonly overridden: Map<HTMLElement, string>;
};

function buildEndpointButtons(
  root: HTMLElement,
  frame: LiveStrokeFrame
): Map<number, HTMLElement> {
  const map = new Map<number, HTMLElement>();
  for (const style of frame.styles.values()) {
    for (const cell of style.endpoints) {
      const btn = root.querySelector<HTMLElement>(`[data-cell="${cell}"]`);
      if (btn) map.set(cell, btn);
    }
  }
  return map;
}

function syncEndpointConnected(
  buttons: ReadonlyMap<number, HTMLElement>,
  frame: LiveStrokeFrame,
  overridden: Map<HTMLElement, string>
): void {
  for (const [pairId, style] of frame.styles) {
    const want = frame.connected.has(pairId) ? 'true' : 'false';
    for (const cell of style.endpoints) {
      const btn = buttons.get(cell);
      if (!btn) continue;
      const current = btn.getAttribute('data-connected');
      if (current === want) continue;
      if (!overridden.has(btn)) overridden.set(btn, current ?? 'false');
      btn.setAttribute('data-connected', want);
    }
  }
}

function restoreEndpointConnected(overridden: Map<HTMLElement, string>): void {
  if (overridden.size === 0) return;
  for (const [btn, original] of overridden) {
    btn.setAttribute('data-connected', original);
  }
  overridden.clear();
}

function canUseCanvas(board: PathGridBoardProps, root: HTMLElement): boolean {
  if (root.hasAttribute('data-native-stroke')) return false;
  const terrain = board.terrain;
  if (!terrain) return true;
  return (
    !terrain.hex &&
    !terrain.wrap &&
    terrain.bridges.size === 0 &&
    terrain.portals.length === 0 &&
    (terrain.locks?.size ?? 0) === 0 &&
    (terrain.gates?.size ?? 0) === 0
  );
}

function createCanvasState(port: LiveStroke): CanvasState {
  return {
    background: createBackground(port.openBackgroundPainter),
    mode: 'idle',
    rafId: 0,
    pending: null,
    palette: null,
    buttons: null,
    lastWidth: 0,
    lastHeight: 0,
    lastCols: 0,
    lastRows: 0,
    lastDirty: null,
    lastConnectedRef: null,
    overridden: new Map(),
  };
}

function sizeCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  state: CanvasState,
  source: {
    readonly root: HTMLElement;
    readonly grid: PathGridBoardProps;
    readonly box: DOMRect | undefined;
  }
): boolean {
  const view = source.root.ownerDocument.defaultView;
  const dpr = Math.min(Math.max(1, view?.devicePixelRatio ?? 1), MAX_DPR);
  const rect = source.box ?? source.root.getBoundingClientRect();
  const pxW = Math.max(1, Math.round(rect.width * dpr));
  const pxH = Math.max(1, Math.round(rect.height * dpr));
  if (
    pxW === state.lastWidth &&
    pxH === state.lastHeight &&
    source.grid.columns === state.lastCols &&
    source.grid.rows === state.lastRows
  )
    return false;
  state.background.clear();
  state.lastWidth = pxW;
  state.lastHeight = pxH;
  state.lastCols = source.grid.columns;
  state.lastRows = source.grid.rows;
  canvas.width = pxW;
  canvas.height = pxH;
  ctx.setTransform(
    pxW / (source.grid.columns * 100),
    0,
    0,
    pxH / (source.grid.rows * 100),
    0,
    0
  );
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  return true;
}

function renderAll(
  ctx: CanvasRenderingContext2D,
  state: CanvasState,
  grid: PathGridBoardProps,
  frame: LiveStrokeFrame
): void {
  const pal = state.palette;
  if (!pal) return;
  ctx.clearRect(0, 0, grid.columns * 100, grid.rows * 100);
  state.lastDirty = null;
  const bitmap = state.background.take(frame);
  if (bitmap) {
    try {
      ctx.drawImage(bitmap, 0, 0, grid.columns * 100, grid.rows * 100);
    } catch {
      state.background.dispose();
      drawBackground(ctx, frame, pal);
    } finally {
      bitmap.close();
    }
  } else drawBackground(ctx, frame, pal);
  const activeStyle = frame.styles.get(frame.pairId);
  if (activeStyle) {
    drawActivePath(
      ctx,
      {
        cells: frame.active,
        color: pal.tones.get(activeStyle.tone) ?? pal.text,
        connected: frame.connected.has(frame.pairId),
      },
      pal
    );
  }
}

function renderActiveOnly(
  ctx: CanvasRenderingContext2D,
  state: CanvasState,
  source: {
    readonly grid: PathGridBoardProps;
    readonly frame: LiveStrokeFrame;
    readonly resized: boolean;
  }
): void {
  const pal = state.palette;
  if (!pal) return;
  if (!source.resized) {
    if (state.lastDirty)
      ctx.clearRect(
        state.lastDirty.x,
        state.lastDirty.y,
        state.lastDirty.w,
        state.lastDirty.h
      );
    else ctx.clearRect(0, 0, source.grid.columns * 100, source.grid.rows * 100);
  }
  const activeStyle = source.frame.styles.get(source.frame.pairId);
  if (activeStyle) {
    drawActivePath(
      ctx,
      {
        cells: source.frame.active,
        color: pal.tones.get(activeStyle.tone) ?? pal.text,
        connected: source.frame.connected.has(source.frame.pairId),
      },
      pal
    );
  }
  state.lastDirty = activeBounds(source.frame.active);
}

function renderToCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  state: CanvasState,
  source: {
    readonly root: HTMLElement;
    readonly grid: PathGridBoardProps;
    readonly box: DOMRect | undefined;
    readonly frame: LiveStrokeFrame;
  }
): void {
  const resized = sizeCanvas(canvas, ctx, state, source);
  state.palette ??= readCanvasPalette(source.root);
  if (state.mode === 'active' && source.frame.severed.length > 0) {
    state.mode = 'all';
    source.root.setAttribute('data-canvas-drag', 'all');
  }
  if (state.mode === 'active')
    renderActiveOnly(ctx, state, {
      grid: source.grid,
      frame: source.frame,
      resized,
    });
  else renderAll(ctx, state, source.grid, source.frame);
  if (source.frame.connected !== state.lastConnectedRef) {
    state.lastConnectedRef = source.frame.connected;
    state.buttons ??= buildEndpointButtons(source.root, source.frame);
    syncEndpointConnected(state.buttons, source.frame, state.overridden);
  }
}

function resetCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  state: CanvasState,
  root: HTMLElement | undefined
): void {
  if (state.rafId) {
    root?.ownerDocument.defaultView?.cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }
  state.pending = null;
  state.background.clear();
  state.palette = null;
  state.buttons = null;
  state.lastDirty = null;
  state.lastConnectedRef = null;
  if (state.mode === 'idle') return;
  state.mode = 'idle';
  if (state.lastCols > 0 && state.lastRows > 0)
    ctx.clearRect(0, 0, state.lastCols * 100, state.lastRows * 100);
  canvas.style.display = 'none';
  if (root) {
    restoreEndpointConnected(state.overridden);
    root.removeAttribute('data-canvas-drag');
  }
}

function startCanvasDrag(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  state: CanvasState,
  source: {
    readonly root: HTMLElement;
    readonly grid: PathGridBoardProps;
    readonly box: DOMRect | undefined;
    readonly frame: LiveStrokeFrame;
  }
): void {
  state.mode = source.frame.severed.length > 0 ? 'all' : 'active';
  state.palette = readCanvasPalette(source.root);
  state.buttons = buildEndpointButtons(source.root, source.frame);
  state.lastConnectedRef = null;
  state.lastDirty = null;
  canvas.style.display = 'block';
  source.root.setAttribute('data-canvas-drag', state.mode);
  renderToCanvas(canvas, context, state, source);
  state.pending = null;
}

export function attachCanvasStroke(
  board: () => PathGridBoardProps,
  host: () => HTMLElement | undefined,
  canvas: HTMLCanvasElement,
  port: LiveStroke
): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  const context = ctx;
  const state = createCanvasState(port);

  function flushFrame() {
    state.rafId = 0;
    const frame = state.pending;
    const root = host();
    if (state.mode === 'idle' || !frame || !root) return;
    state.pending = null;
    renderToCanvas(canvas, context, state, {
      root,
      grid: board(),
      box: port.box,
      frame,
    });
  }

  function paintFrame(frame: LiveStrokeFrame): boolean {
    const root = host();
    const grid = board();
    if (!root || !port.pointer || !canUseCanvas(grid, root)) return false;
    state.pending = frame;
    if (state.mode === 'idle') {
      startCanvasDrag(canvas, context, state, {
        root,
        grid,
        box: port.box,
        frame,
      });
      return true;
    }
    const view = root.ownerDocument.defaultView;
    if (view?.requestAnimationFrame) {
      if (state.palette && (state.mode === 'all' || frame.severed.length > 0))
        state.background.prepare(frame, state.palette, state);
      if (!state.rafId) state.rafId = view.requestAnimationFrame(flushFrame);
    } else flushFrame();
    return true;
  }

  const clearFrame = () => resetCanvas(canvas, context, state, host());
  port.paintFrame = paintFrame;
  port.clearFrame = clearFrame;
  return () => {
    clearFrame();
    state.background.dispose();
    if (port.paintFrame === paintFrame) delete port.paintFrame;
    if (port.clearFrame === clearFrame) delete port.clearFrame;
  };
}

type Size = {
  lastWidth: number;
  lastHeight: number;
  lastCols: number;
  lastRows: number;
};
export function createBackground(
  start: (() => BackgroundPainter | null) | undefined
) {
  let actor: BackgroundPainter | null | undefined;
  let target: LiveStrokeFrame | undefined;
  let misses = 0;
  let ready: ImageBitmap | undefined;
  function clear() {
    target = undefined;
    ready?.close();
    ready = undefined;
  }
  function dispose() {
    clear();
    actor?.stop();
    actor = null;
  }
  function prepare(frame: LiveStrokeFrame, palette: CanvasPalette, size: Size) {
    clear();
    if (
      frame.paths.length < 15 ||
      size.lastWidth > 4096 ||
      size.lastHeight > 4096
    )
      return;
    if (actor === undefined) actor = start?.() ?? null;
    if (!actor || actor.pending()) return;
    target = frame;
    void actor
      .ask({
        width: size.lastWidth,
        height: size.lastHeight,
        columns: size.lastCols,
        rows: size.lastRows,
        palette,
        frame: { ...frame, active: [] },
      })
      .then((bitmap) => {
        if (target === frame) ready = bitmap;
        else {
          bitmap.close();
          if (++misses >= 4) dispose();
        }
      }, dispose);
  }
  function take(frame: LiveStrokeFrame) {
    const bitmap = target === frame ? ready : undefined;
    if (bitmap) {
      ready = undefined;
      misses = 0;
    }
    clear();
    return bitmap;
  }
  return { prepare, take, clear, dispose };
}
