import { swipeRubberBandOffset } from './swipe-physics';

type EscapeDismissHandler = () => void;

type EscapeDismissEntry = {
  readonly handler: EscapeDismissHandler;
  readonly isActive?: (() => boolean) | undefined;
};

function createEscapeDismissStack() {
  const stack: EscapeDismissEntry[] = [];
  let listening = false;

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const entry = stack[i];
      if (entry === undefined) continue;
      if (entry.isActive !== undefined && !entry.isActive()) continue;
      event.preventDefault();
      event.stopPropagation();
      entry.handler();
      return;
    }
  }

  function ensureListener(): void {
    if (listening || typeof document === 'undefined') return;
    document.addEventListener('keydown', onDocumentKeyDown, true);
    listening = true;
  }

  function teardownListenerIfIdle(): void {
    if (!listening || stack.length > 0) return;
    document.removeEventListener('keydown', onDocumentKeyDown, true);
    listening = false;
  }

  return {
    push(handler: EscapeDismissHandler, isActive?: () => boolean): () => void {
      const entry: EscapeDismissEntry = { handler, isActive };
      stack.push(entry);
      ensureListener();
      return () => {
        const index = stack.lastIndexOf(entry);
        if (index >= 0) stack.splice(index, 1);
        teardownListenerIfIdle();
      };
    },
  };
}

const escapeDismissStack = createEscapeDismissStack();

export function pushEscapeDismissHandler(
  handler: EscapeDismissHandler,
  isActive?: () => boolean
): () => void {
  return escapeDismissStack.push(handler, isActive);
}

export type SwipeDismissDirection = 'down' | 'up' | 'right' | 'left';

export type SwipeAxis = 'x' | 'y';

export type SwipePoint = {
  readonly x: number;
  readonly y: number;
  readonly timeMs: number;
};

export type SwipeDismissConfig = {
  readonly directions: readonly SwipeDismissDirection[];
  readonly slopPx?: number | undefined;
  readonly minDismissPx?: number | undefined;
  readonly maxDismissPx?: number | undefined;
  readonly dismissRatio?: number | undefined;
  readonly velocityThreshold?: number | undefined;
  readonly minFlickPx?: number | undefined;
  readonly fallbackSpanPx?: number | undefined;
  readonly rubberBandPx?: number | undefined;
};

export type SwipeDismissState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'pending'; readonly start: SwipePoint }
  | { readonly phase: 'rejected' }
  | {
      readonly phase: 'dragging';
      readonly direction: SwipeDismissDirection;
      readonly anchor: number;
      readonly offset: number;
      readonly velocity: number;
      readonly lastPos: number;
      readonly lastTimeMs: number;
      readonly spanPx: number;
    };

export type SwipeMoveContext = {
  readonly spanPx: (direction: SwipeDismissDirection) => number;
  readonly canEngage?: (direction: SwipeDismissDirection) => boolean;
};

const DEFAULT_SWIPE_SLOP_PX = 8;
const DEFAULT_SWIPE_MIN_DISMISS_PX = 64;
const DEFAULT_SWIPE_MAX_DISMISS_PX = 140;
const DEFAULT_SWIPE_DISMISS_RATIO = 0.3;
const DEFAULT_SWIPE_VELOCITY_THRESHOLD = 0.45;
const DEFAULT_SWIPE_MIN_FLICK_PX = 20;
const DEFAULT_SWIPE_FALLBACK_SPAN_PX = 240;
const VELOCITY_STALE_MS = 120;
const VELOCITY_SMOOTHING = 0.4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function swipeAxis(direction: SwipeDismissDirection): SwipeAxis {
  return direction === 'down' || direction === 'up' ? 'y' : 'x';
}

function swipeSign(direction: SwipeDismissDirection): 1 | -1 {
  return direction === 'down' || direction === 'right' ? 1 : -1;
}

export function swipeOppositeDirection(
  direction: SwipeDismissDirection
): SwipeDismissDirection {
  if (direction === 'down') return 'up';
  if (direction === 'up') return 'down';
  if (direction === 'right') return 'left';
  return 'right';
}

function swipePointCoord(
  point: SwipePoint,
  direction: SwipeDismissDirection
): number {
  return swipeAxis(direction) === 'y' ? point.y : point.x;
}

export function swipeDirectionFromDelta(
  dx: number,
  dy: number,
  slopPx = DEFAULT_SWIPE_SLOP_PX
): SwipeDismissDirection | null {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < slopPx && absY < slopPx) return null;
  if (absY >= absX) return dy > 0 ? 'down' : 'up';
  return dx > 0 ? 'right' : 'left';
}

export function swipeTransformCss(
  direction: SwipeDismissDirection,
  offset: number
): string {
  const signed = offset * swipeSign(direction);
  const precise = Math.round(signed * 100) / 100 || 0;
  const x = swipeAxis(direction) === 'x' ? precise : 0;
  const y = swipeAxis(direction) === 'y' ? precise : 0;
  return `translate3d(${x}px, ${y}px, 0)`;
}

export function swipeProgress(
  offset: number,
  spanPx: number,
  fallbackSpanPx = DEFAULT_SWIPE_FALLBACK_SPAN_PX
): number {
  const effectiveSpan = spanPx > 0 ? spanPx : fallbackSpanPx;
  if (effectiveSpan <= 0) return 0;
  return clamp(Math.max(0, offset) / effectiveSpan, 0, 1);
}

export function swipeBackdropOpacity(progress: number): number {
  return clamp(1 - clamp(progress, 0, 1) * 0.85, 0.15, 1);
}

export function swipeItemOpacity(progress: number): number {
  return clamp(1 - clamp(progress, 0, 1) * 0.85, 0.15, 1);
}

export function startSwipe(point: SwipePoint): SwipeDismissState {
  return { phase: 'pending', start: point };
}

function nextVelocity(args: {
  readonly previous: number;
  readonly delta: number;
  readonly dtMs: number;
}): number {
  if (args.dtMs > VELOCITY_STALE_MS) return 0;
  if (args.dtMs <= 0) return args.previous;
  const instant = args.delta / args.dtMs;
  if (args.previous === 0) return instant;
  return (
    args.previous * (1 - VELOCITY_SMOOTHING) + instant * VELOCITY_SMOOTHING
  );
}

function resolveEngageDirection(
  motion: SwipeDismissDirection,
  config: SwipeDismissConfig
): {
  readonly direction: SwipeDismissDirection;
  readonly reverse: boolean;
} | null {
  if (config.directions.includes(motion)) {
    return { direction: motion, reverse: false };
  }
  const opposite = swipeOppositeDirection(motion);
  if ((config.rubberBandPx ?? 0) > 0 && config.directions.includes(opposite)) {
    return { direction: opposite, reverse: true };
  }
  return null;
}

function resolvePendingSwipe(
  start: SwipePoint,
  point: SwipePoint,
  config: SwipeDismissConfig,
  context: SwipeMoveContext
): SwipeDismissState {
  const slopPx = config.slopPx ?? DEFAULT_SWIPE_SLOP_PX;
  const motion = swipeDirectionFromDelta(
    point.x - start.x,
    point.y - start.y,
    slopPx
  );
  if (motion === null) return { phase: 'pending', start };
  const engaged = resolveEngageDirection(motion, config);
  if (engaged === null || context.canEngage?.(motion) === false)
    return { phase: 'rejected' };
  const { direction, reverse } = engaged;
  const startPos = swipePointCoord(start, direction);
  const pos = swipePointCoord(point, direction);
  const sign = swipeSign(direction);
  const anchor = startPos + (reverse ? -sign : sign) * slopPx;
  const rawOffset = (pos - anchor) * sign;
  const offset = reverse
    ? swipeRubberBandOffset(rawOffset, config.rubberBandPx)
    : Math.max(0, rawOffset);
  const span = context.spanPx(direction);
  const fallback = config.fallbackSpanPx ?? DEFAULT_SWIPE_FALLBACK_SPAN_PX;
  return {
    phase: 'dragging',
    direction,
    anchor,
    offset,
    velocity: nextVelocity({
      previous: 0,
      delta: offset,
      dtMs: point.timeMs - start.timeMs,
    }),
    lastPos: pos,
    lastTimeMs: point.timeMs,
    spanPx: span > 0 ? span : fallback,
  };
}

export function moveSwipe(
  state: SwipeDismissState,
  point: SwipePoint,
  config: SwipeDismissConfig,
  context: SwipeMoveContext
): SwipeDismissState {
  if (state.phase === 'idle' || state.phase === 'rejected') return state;
  if (state.phase === 'pending')
    return resolvePendingSwipe(state.start, point, config, context);
  const pos = swipePointCoord(point, state.direction);
  const sign = swipeSign(state.direction);
  const offset = swipeRubberBandOffset(
    (pos - state.anchor) * sign,
    config.rubberBandPx
  );
  const velocity = nextVelocity({
    previous: state.velocity,
    delta: (pos - state.lastPos) * sign,
    dtMs: point.timeMs - state.lastTimeMs,
  });
  return {
    ...state,
    offset,
    velocity,
    lastPos: pos,
    lastTimeMs: point.timeMs,
  };
}

function swipeDismissThreshold(
  spanPx: number,
  config: SwipeDismissConfig
): number {
  const minPx = config.minDismissPx ?? DEFAULT_SWIPE_MIN_DISMISS_PX;
  const maxPx = config.maxDismissPx ?? DEFAULT_SWIPE_MAX_DISMISS_PX;
  const ratio = config.dismissRatio ?? DEFAULT_SWIPE_DISMISS_RATIO;
  const fallback = config.fallbackSpanPx ?? DEFAULT_SWIPE_FALLBACK_SPAN_PX;
  const effectiveSpan = spanPx > 0 ? spanPx : fallback;
  return clamp(effectiveSpan * ratio, minPx, maxPx);
}

export function shouldDismissSwipe(
  state: SwipeDismissState,
  config: SwipeDismissConfig
): boolean {
  if (state.phase !== 'dragging') return false;
  if (state.offset >= swipeDismissThreshold(state.spanPx, config)) return true;
  const velocityThreshold =
    config.velocityThreshold ?? DEFAULT_SWIPE_VELOCITY_THRESHOLD;
  const minFlickPx = config.minFlickPx ?? DEFAULT_SWIPE_MIN_FLICK_PX;
  return state.velocity >= velocityThreshold && state.offset >= minFlickPx;
}
