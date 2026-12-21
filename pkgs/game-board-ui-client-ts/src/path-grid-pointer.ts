import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { PathTone } from '@pkgs/game-ui-client-ts/game-tile/board-art';
import {
  hexAt,
  hexSegment,
  type PathTerrain,
  pathGridSegment,
  watchTraceBounds,
} from './path-grid-board/geometry';
import type { LiveStroke } from './path-grid-board/live-stroke';
import {
  clamp,
  EDGE,
  gridPoint,
  isOutsideGrid,
  type GridPoint as Point,
  pathGridClamp,
  pathGridSettle,
  settleAxis,
  settleMargin,
} from './path-grid-board/pointer-settle';
import { wrapOvershootTarget } from './path-grid-board/wrap';

export { pathGridClamp, pathGridSegment, pathGridSettle };
export type PathGridTone = PathTone;

export type PathGridEndpoint = {
  readonly cell: number;
  readonly tracing?: boolean | undefined;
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

const PATH_TAP_SLOP = 8;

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
    stroke.pointer = !stroke.native;
    stroke.box = ctx.session.box;
  }
  const doc = root.ownerDocument;
  const stopWatching = watchTraceBounds(root, () => {
    ctx.session.box = undefined;
    if (stroke) stroke.box = undefined;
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
      stroke.pointer = false;
      stroke.box = undefined;
      stroke.clearFrame?.();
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

type MutablePoint = { x: number; y: number };

type PathGridSession = {
  box: DOMRect | undefined;
  capturedBy: Element | undefined;
  active: number | null;
  previous: MutablePoint | null;
  origin: Point | null;
  raw: boolean;
  traced: boolean;
  wrappedOut: boolean;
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

function handleWrapBoundary(
  ctx: PointerContext,
  raw: Point,
  outside: boolean
): boolean {
  const { props, session } = ctx;
  if (outside) {
    if (session.wrappedOut) return true;
    const wrapped = wrapOvershootTarget(props, raw, session.lastCell);
    if (wrapped === null) return false;
    assert.positiveInteger(
      props.columns,
      'path grid columns must be a positive integer'
    );
    session.lastCell = wrapped;
    session.previous = {
      x: (wrapped % props.columns) + 0.5,
      y: Math.floor(wrapped / props.columns) + 0.5,
    };
    session.traced = true;
    session.wrappedOut = true;
    props.onTraceMove?.(wrapped, false);
    return true;
  }
  if (!session.wrappedOut) return false;
  session.wrappedOut = false;
  session.previous = pathGridClamp(raw, props);
  const reentry = cellAt(props, session.previous);
  if (reentry !== null && reentry !== session.lastCell) {
    session.lastCell = reentry;
    props.onTraceMove?.(reentry, false);
  }
  return true;
}

function emitTraceCells(
  ctx: PointerContext,
  cells: readonly number[],
  outside: boolean
): void {
  for (const cell of cells) {
    ctx.session.lastCell = cell;
    ctx.session.traced = true;
    ctx.props.onTraceMove?.(cell, outside);
  }
}

function traceHexSample(
  ctx: PointerContext,
  rawX: number,
  rawY: number,
  outside: boolean
): void {
  const { props, session } = ctx;
  const previous = session.previous;
  if (previous === null) return;
  const next = pathGridClamp({ x: rawX, y: rawY }, props);
  const from = { x: previous.x, y: previous.y };
  previous.x = next.x;
  previous.y = next.y;
  emitTraceCells(ctx, hexSegment(props, from, next, session.lastCell), outside);
}

function traceSquareSample(
  ctx: PointerContext,
  rawX: number,
  rawY: number,
  margin: number
): void {
  const { props, session } = ctx;
  const previous = session.previous;
  if (previous === null) return;
  const outside =
    rawX < 0 || rawY < 0 || rawX >= props.columns || rawY >= props.rows;
  const nextX = settleAxis(
    previous.x,
    clamp(rawX, 0, props.columns - EDGE),
    margin
  );
  const nextY = settleAxis(
    previous.y,
    clamp(rawY, 0, props.rows - EDGE),
    margin
  );
  const crossed =
    Math.floor(previous.x) !== Math.floor(nextX) ||
    Math.floor(previous.y) !== Math.floor(nextY);
  if (!crossed) {
    previous.x = nextX;
    previous.y = nextY;
    return;
  }
  const from = { x: previous.x, y: previous.y };
  previous.x = nextX;
  previous.y = nextY;
  emitTraceCells(
    ctx,
    pathGridSegment(from, { x: nextX, y: nextY }, props),
    outside
  );
}

function advanceSample(
  ctx: PointerContext,
  rawX: number,
  rawY: number,
  box: DOMRect
): void {
  const { props } = ctx;
  const outside = isOutsideGrid(rawX, rawY, props);
  if (
    props.terrain?.wrap &&
    handleWrapBoundary(ctx, { x: rawX, y: rawY }, outside)
  )
    return;
  if (props.terrain?.hex) traceHexSample(ctx, rawX, rawY, outside);
  else {
    assert.positiveInteger(
      props.columns,
      'path grid columns must be a positive integer'
    );
    traceSquareSample(ctx, rawX, rawY, settleMargin(box.width / props.columns));
  }
}

function traceSample(
  ctx: PointerContext,
  sample: PointerEvent,
  box: DOMRect
): void {
  const { props, session } = ctx;
  const previous = session.previous;
  if (previous === null || box.width <= 0 || box.height <= 0) return;
  const rawX = ((sample.clientX - box.left) / box.width) * props.columns;
  const rawY = ((sample.clientY - box.top) / box.height) * props.rows;
  if (rawX === previous.x && rawY === previous.y) return;
  if (session.origin && !session.traced)
    updateTap(ctx, sample, { x: rawX, y: rawY });
  advanceSample(ctx, rawX, rawY, box);
}

function stampStroke(stroke: LiveStroke | undefined, time: number) {
  if (stroke?.native) stroke.offset = Math.round(time - (stroke.started ?? 0));
}

function readTraceBox(ctx: PointerContext): DOMRect | undefined {
  const box = (ctx.session.box ??= ctx.element()?.getBoundingClientRect());
  if (box && ctx.props.liveStroke) ctx.props.liveStroke.box = box;
  return box;
}

function moveTrace(ctx: PointerContext, event: PointerEvent): void {
  const { props, session } = ctx;
  if (session.active !== event.pointerId || props.disabled === true) return;
  if (session.raw && event.type === 'pointermove') return;
  if (event.type !== 'pointerrawupdate') event.preventDefault();
  const box = readTraceBox(ctx);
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
  session.previous = { x: start.x, y: start.y };
  session.lastCell = cell;
  session.raw = false;
  session.traced = false;
  session.wrappedOut = false;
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
      wrappedOut: false,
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
