import type { PathTone } from '@pkgs/game-ui-client-ts/game-tile/board-art';
import { definePrimitive } from '@ui-sdk/core';
import { createParts } from '@ui-sdk/solid/primitive';
import {
  hexAt,
  hexSegment,
  type PathTerrain,
  pathGridSegment,
  watchTraceBounds,
} from './path-grid-board/geometry';
import type { LiveStroke } from './path-grid-board/live-stroke';
import type { PathGridTopology } from './path-grid-board/topology';

export { pathGridSegment };
export type PathGridTone = PathTone;

export type PathGridEndpoint = {
  readonly cell: number;
  readonly tracing?: boolean | undefined;
  readonly target?: boolean | undefined;
  readonly label: string;
  readonly tone: PathGridTone;
  readonly connected: boolean;
};

export type PathGridLine = {
  readonly stitch?: number;
  readonly id: string;
  readonly cells: readonly number[];
  readonly tone: PathGridTone;
  readonly connected: boolean;
  readonly reserved?: readonly number[];
  readonly provisional?: boolean | undefined;
  readonly ghost?: boolean | undefined;
};

export type PathGridTraceCancellation =
  | 'interrupted'
  | 'stationary'
  | 'pointer-lost';

export type PathGridRejection = {
  readonly cell: number;
  readonly count: number;
};

export type PathGridBoardProps = {
  readonly onNativeBoard?: ((active: boolean) => void) | undefined;
  readonly liveStroke?: LiveStroke | undefined;
  readonly editing?: boolean | undefined;
  readonly terrain?: PathTerrain | undefined;
  readonly traceFocus?: ((index: number) => number) | undefined;
  readonly columns: number;
  readonly rows: number;
  readonly label: string;
  readonly testId: string;
  readonly endpoints: readonly PathGridEndpoint[];
  readonly lines: readonly PathGridLine[];
  readonly cellLabel: (index: number) => string;
  /** The endpoint chosen for editing; marked independently of pair color and focus. */
  readonly selectedCell?: number | undefined;
  readonly rejected?: PathGridRejection | undefined;
  readonly topology?: PathGridTopology | undefined;
  readonly solved?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly traceHint?: string;
  readonly onActivate?: ((index: number) => void) | undefined;
  readonly onNavigate?: ((index: number) => void) | undefined;
  readonly onCellKey?: ((key: string, index: number) => boolean) | undefined;
  readonly onTraceStart?: ((index: number) => void) | undefined;
  readonly onTraceMove?:
    | ((index: number, outside?: boolean) => void)
    | undefined;
  readonly onTraceEnd?: (() => void) | undefined;
  readonly onTraceCancel?:
    | ((reason: PathGridTraceCancellation) => void)
    | undefined;
};

type Point = { readonly x: number; readonly y: number };
type Grid = { readonly columns: number; readonly rows: number };

const SETTLE_MARGIN = 0.2;

function settleMargin(pitch: number, pointerType: string): number {
  const margin = pitch < 24 ? 0.1 : SETTLE_MARGIN;
  return pointerType === 'touch' ? Math.min(margin, 3 / pitch) : margin;
}

const PATH_TAP_SLOP = 8;
const EDGE = 1e-6;

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(value, high));

export function pathGridClamp(point: Point, grid: Grid): Point {
  return {
    x: clamp(point.x, 0, grid.columns - EDGE),
    y: clamp(point.y, 0, grid.rows - EDGE),
  };
}

function settleAxis(from: number, to: number, margin: number): number {
  const cell = Math.floor(from);
  const withinMargin = to >= cell - margin && to < cell + 1 + margin;
  return withinMargin ? clamp(to, cell, cell + 1 - EDGE) : to;
}

export function pathGridSettle(
  from: Point,
  to: Point,
  grid: Grid,
  margin = SETTLE_MARGIN
): Point {
  const inside = pathGridClamp(to, grid);
  return {
    x: settleAxis(from.x, inside.x, margin),
    y: settleAxis(from.y, inside.y, margin),
  };
}

function rawGridPoint(
  event: PointerEvent,
  box: DOMRect | undefined,
  grid: Grid
) {
  if (box === undefined || box.width <= 0 || box.height <= 0) return null;
  return {
    x: ((event.clientX - box.left) / box.width) * grid.columns,
    y: ((event.clientY - box.top) / box.height) * grid.rows,
  };
}

function insideGrid(point: Point, grid: Grid): boolean {
  return (
    point.x >= 0 &&
    point.y >= 0 &&
    point.x < grid.columns &&
    point.y < grid.rows
  );
}

function gridPoint(
  event: PointerEvent,
  box: DOMRect | undefined,
  grid: Grid
): Point | null {
  const point = rawGridPoint(event, box, grid);
  return point && insideGrid(point, grid) ? point : null;
}

function coalescedSamples(
  event: Partial<Pick<PointerEvent, 'getCoalescedEvents'>>
) {
  return event.getCoalescedEvents?.() ?? [];
}

function focusStart(
  root: HTMLElement | undefined,
  index: number,
  type: string
) {
  if (type === 'touch' && root?.hasAttribute('data-native-stroke'))
    return index;
  root
    ?.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)
    ?.focus({ preventScroll: true });
  return index;
}

function capturePointer(
  element: Element | undefined,
  pointer: number
): boolean {
  if (element === undefined) return false;
  try {
    element.setPointerCapture(pointer);
    return true;
  } catch {
    return false;
  }
}

function releasePointer(
  element: Element | undefined,
  pointer: number
): boolean {
  if (element === undefined) return false;
  try {
    element.releasePointerCapture(pointer);
    return true;
  } catch {
    return false;
  }
}

function canStart(event: PointerEvent, props: PathGridBoardProps) {
  return props.disabled !== true && event.button === 0 && event.isPrimary;
}

function listenToRawSamples(ctx: PointerContext, root: HTMLElement) {
  const raw = (event: Event) => {
    if (!(event instanceof PointerEvent)) return;
    if (event.pointerId === ctx.session.active) {
      ctx.session.raw = true;
      moveTrace(ctx, event);
    }
  };
  root.addEventListener('pointerrawupdate', raw);
  return () => root.removeEventListener('pointerrawupdate', raw);
}

function listenDuringTrace(ctx: PointerContext, down: PointerEvent) {
  const root = ctx.element();
  if (!root) return () => undefined;
  const stroke = ctx.props.liveStroke;
  if (stroke) {
    stroke.started = down.timeStamp;
    stroke.touch = down.pointerType === 'touch';
    stroke.native = stroke.touch && root.hasAttribute('data-native-stroke');
  }
  const doc = root.ownerDocument;
  const stopWatching = watchTraceBounds(root, () => {
    ctx.session.box = undefined;
  });
  const interrupt = () => cancelTrace(ctx, 'interrupted');
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') interrupt();
  };
  const second = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && event.pointerId !== ctx.session.active)
      interrupt();
  };
  const release = (event: PointerEvent) => endTrace(ctx, event);
  const losePointer = () => cancelTrace(ctx, 'pointer-lost');
  const lost = (event: PointerEvent) => {
    if (event.pointerId === ctx.session.active) losePointer();
  };
  const stopRaw = listenToRawSamples(ctx, root);
  doc.addEventListener('keydown', escape, true);
  doc.addEventListener('pointerdown', second, true);
  doc.addEventListener('pointerup', release);
  doc.addEventListener('pointercancel', lost);
  doc.defaultView?.addEventListener('blur', losePointer);
  return () => {
    if (stroke) {
      stroke.touch = false;
      stroke.native = false;
    }
    stopRaw();
    stopWatching();
    doc.removeEventListener('keydown', escape, true);
    doc.removeEventListener('pointerdown', second, true);
    doc.removeEventListener('pointerup', release);
    doc.removeEventListener('pointercancel', lost);
    doc.defaultView?.removeEventListener('blur', losePointer);
  };
}

type PathGridSession = {
  box: DOMRect | undefined;
  capturedBy: Element | undefined;
  active: number | null;
  previous: Point | null;
  origin: Point | null;
  raw: boolean;
  traced: boolean;
  lastCell: number;
  stopListening: () => void;
};

type PointerContext = {
  readonly props: PathGridBoardProps;
  readonly element: () => HTMLDivElement | undefined;
  readonly session: PathGridSession;
};

function activePointer(ctx: PointerContext): number | null {
  return ctx.session.active;
}

function cancelTrace(
  ctx: PointerContext,
  reason: PathGridTraceCancellation
): void {
  const { session, props } = ctx;
  if (session.active === null) return;
  const pointer = session.active;
  session.active = null;
  session.stopListening();
  releasePointer(session.capturedBy, pointer);
  session.capturedBy = undefined;
  props.onTraceCancel?.(reason);
}

function cellAt(props: PathGridBoardProps, point: Point) {
  return props.terrain?.hex
    ? hexAt(props, point)
    : Math.floor(point.y) * props.columns + Math.floor(point.x);
}

function updateTap(ctx: PointerContext, sample: PointerEvent, raw: Point) {
  const { session, props } = ctx;
  if (!session.origin || session.traced) return;
  const distance = Math.hypot(
    sample.clientX - session.origin.x,
    sample.clientY - session.origin.y
  );
  if (distance > PATH_TAP_SLOP || cellAt(props, raw) !== session.lastCell)
    session.origin = null;
}

function traceSample(
  ctx: PointerContext,
  sample: PointerEvent,
  box: DOMRect
): void {
  const { props, session } = ctx;
  const raw = rawGridPoint(sample, box, props);
  const previous = session.previous;
  if (raw === null || previous === null) return;
  if (raw.x === previous.x && raw.y === previous.y) return;
  updateTap(ctx, sample, raw);
  const outside = !insideGrid(raw, props);
  if (props.terrain?.hex) {
    const next = pathGridClamp(raw, props);
    session.previous = next;
    for (const cell of hexSegment(props, previous, next, session.lastCell)) {
      session.lastCell = cell;
      session.traced = true;
      props.onTraceMove?.(cell, outside);
    }
    return;
  }
  const next = pathGridSettle(
    previous,
    raw,
    props,
    settleMargin(box.width / props.columns, sample.pointerType)
  );
  session.previous = next;
  if (
    Math.floor(previous.x) === Math.floor(next.x) &&
    Math.floor(previous.y) === Math.floor(next.y)
  )
    return;
  for (const cell of pathGridSegment(previous, next, props)) {
    session.traced = true;
    props.onTraceMove?.(cell, outside);
  }
}

function stampStroke(stroke: LiveStroke | undefined, time: number) {
  if (stroke?.native) stroke.offset = Math.round(time - (stroke.started ?? 0));
}

function moveTrace(ctx: PointerContext, event: PointerEvent): void {
  const { props, element, session } = ctx;
  if (session.active !== event.pointerId || props.disabled === true) return;
  if (session.raw && event.type === 'pointermove') return;
  if (event.type !== 'pointerrawupdate') event.preventDefault();
  const box = (session.box ??= element()?.getBoundingClientRect());
  if (!box) return;
  stampStroke(props.liveStroke, event.timeStamp);
  for (const sample of coalescedSamples(event)) {
    if (activePointer(ctx) === null) return;
    traceSample(ctx, sample, box);
  }
  if (activePointer(ctx) !== null) traceSample(ctx, event, box);
}

function startingCell(ctx: PointerContext, event: PointerEvent, start: Point) {
  const target = event.target;
  if (!ctx.props.terrain?.hex && target instanceof Element) {
    const tile = target.closest('[data-cell]');
    if (tile && ctx.element()?.contains(tile))
      return Number(tile.getAttribute('data-cell'));
  }
  return cellAt(ctx.props, start);
}

function captureTrace(ctx: PointerContext, event: PointerEvent): void {
  const { element, session } = ctx;
  const target =
    event.target instanceof Element
      ? event.target.closest('[data-cell]')
      : null;
  const owner = target ?? element();
  session.capturedBy = capturePointer(owner, event.pointerId)
    ? owner
    : undefined;
}

function beginTrace(ctx: PointerContext, event: PointerEvent): void {
  const { props, element, session } = ctx;
  if (
    session.active !== null ||
    props.onTraceStart === undefined ||
    !canStart(event, props)
  )
    return;
  const clip = element()?.getBoundingClientRect();
  const start = gridPoint(event, clip, props);
  if (start === null) return;
  const cell = startingCell(ctx, event, start);
  if (cell === null || (!props.editing && props.terrain?.holes.has(cell)))
    return;
  event.preventDefault();
  session.box = clip;
  session.active = event.pointerId;
  session.origin = { x: event.clientX, y: event.clientY };
  session.previous = start;
  session.lastCell = cell;
  session.raw = false;
  session.traced = false;
  session.stopListening = listenDuringTrace(ctx, event);
  captureTrace(ctx, event);
  if (event.pointerType === 'touch')
    element()?.dispatchEvent(new Event('drawingstart', { bubbles: true }));
  const index = focusStart(element(), cell, event.pointerType);
  props.onTraceStart(index);
}

function endTrace(ctx: PointerContext, event: PointerEvent): void {
  const { props, session } = ctx;
  if (session.active !== event.pointerId) return;
  moveTrace(ctx, event);
  const pointer = activePointer(ctx);
  if (pointer === null) return;
  if (!session.traced) {
    cancelTrace(ctx, session.origin ? 'stationary' : 'interrupted');
    return;
  }
  session.active = null;
  session.stopListening();
  releasePointer(session.capturedBy, pointer);
  session.capturedBy = undefined;
  if (props.disabled !== true) props.onTraceEnd?.();
}

export function createPathGridPointer(
  props: PathGridBoardProps,
  element: () => HTMLDivElement | undefined
) {
  const ctx: PointerContext = {
    props,
    element,
    session: {
      active: null,
      box: undefined,
      capturedBy: undefined,
      origin: null,
      previous: null,
      raw: false,
      traced: false,
      lastCell: -1,
      stopListening: () => undefined,
    },
  };
  return {
    cancel: () => cancelTrace(ctx, 'interrupted'),
    down: (event: PointerEvent): void => beginTrace(ctx, event),
    move: (event: PointerEvent): void => moveTrace(ctx, event),
    up: (event: PointerEvent): void => endTrace(ctx, event),
    lost(event: PointerEvent): void {
      if (ctx.session.active === event.pointerId)
        cancelTrace(ctx, 'pointer-lost');
    },
  };
}

function traceState(options: { board: PathGridBoardProps }) {
  return {
    disabled: options.board.disabled === true,
    available: !!options.board.onTraceStart,
  };
}

function pathCells(board: PathGridBoardProps) {
  return Array.from({ length: board.rows * board.columns }, (_, index) => ({
    value: String(index),
    label: board.cellLabel(index),
    index,
  }));
}

const trace = definePrimitive({
  name: 'path-grid',
  options: { board: 'value' },
  state: traceState,
  sync: traceState,
  api: (context) => {
    function writable() {
      const board = context.options().board;
      if (board.disabled || !board.onTraceStart)
        throw new Error('This path is read-only.');
      return board;
    }
    function index(board: PathGridBoardProps, value: unknown) {
      const cell = pathCells(board).find(
        (cell) =>
          cell.value === value || cell.index === value || cell.label === value
      );
      if (!cell) throw new Error('Choose a cell on the current board.');
      return cell.index;
    }
    return {
      cells: () => pathCells(context.options().board),
      beginPath: (v: unknown) => {
        const b = writable();
        b.onTraceStart?.(index(b, v));
      },
      extendPath: (v: unknown) => {
        const b = writable();
        b.onTraceMove?.(index(b, v));
      },
      finishPath: () => writable().onTraceEnd?.(),
      cancelPath: () => writable().onTraceCancel?.('interrupted'),
      clearPathAt: (v: unknown) => {
        const b = writable();
        if (!b.onCellKey?.('Delete', index(b, v)))
          throw new Error('This board does not clear paths.');
      },
    };
  },
  agent: {
    actions: [
      'beginPath',
      'extendPath',
      'finishPath',
      'cancelPath',
      'clearPathAt',
    ],
    items: (api) => api.cells(),
    shown: (state) => state.available,
  },
  slots: (slot) => ({ root: slot({}) }),
});
export const { Root: TraceSurface } = createParts(trace, { root: 'div' });
