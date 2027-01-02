import type {
  ClockContextValue,
  FramePort,
} from '@platform/clock-client/solid';
import {
  type SwipeDismissConfig,
  type SwipeDismissDirection,
  type SwipeDismissState,
  swipeAxis,
  swipeDirectionFromDelta,
  swipeItemOpacity,
  swipeOppositeDirection,
} from '@platform/ui-shared/escape-dismiss-stack';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';

const MAX_ANCESTOR_DEPTH = 32;
const IGNORED_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [role="slider"], [data-swipe-ignore]';

export type SwipeEdgeZone = {
  readonly edge: 'left' | 'right' | 'inline-start';
  readonly sizePx: number;
};

export type SwipeProgressMeta = {
  readonly dismissing?: boolean | undefined;
  readonly durationMs?: number | undefined;
};

export type SwipeDismissOptions = {
  readonly directions: () => readonly SwipeDismissDirection[];
  readonly enabled?: (() => boolean) | undefined;
  readonly onDismiss: () => void;
  readonly edgeZone?: SwipeEdgeZone | undefined;
  readonly startGuard?:
    | ((target: EventTarget | null, hostEl: HTMLElement) => boolean)
    | undefined;
  readonly fadeElement?: boolean | undefined;
  readonly completeBeforeDismiss?: boolean | undefined;
  readonly onThresholdChange?: ((crossed: boolean) => void) | undefined;
  readonly onFrame?:
    | ((progress: number, transform: string) => void)
    | undefined;
  readonly onProgress?:
    | ((progress: number, settling: boolean, meta?: SwipeProgressMeta) => void)
    | undefined;
  readonly config?: Omit<SwipeDismissConfig, 'directions'> | undefined;
};

export type SwipeDismissAttrs = {
  readonly 'data-swiping'?: '' | undefined;
  readonly 'data-swipe-settling'?: '' | undefined;
  readonly 'data-swipe-dismissing'?: '' | undefined;
  readonly 'data-swipe-engaged'?: '' | undefined;
};

export type SwipeDismissHandle = {
  readonly ref: (element: HTMLElement | undefined) => void;
  readonly surfaceRef: (element: HTMLElement | undefined) => void;
  readonly swiping: Accessor<boolean>;
  readonly settling: Accessor<boolean>;
  readonly dismissing: Accessor<boolean>;
  readonly progress: Accessor<number>;
  readonly style: Accessor<JSX.CSSProperties>;
  readonly attrs: Accessor<SwipeDismissAttrs>;
};

type TimersApi = ClockContextValue['timers'] | undefined;

export function capturePointerSafely(
  element: HTMLElement,
  pointerId: number
): boolean {
  if (typeof element.setPointerCapture !== 'function') return false;
  try {
    element.setPointerCapture(pointerId);
    return true;
  } catch {
    return false;
  }
}

export function releasePointerSafely(
  element: HTMLElement,
  pointerId: number
): boolean {
  if (typeof element.releasePointerCapture !== 'function') return false;
  try {
    element.releasePointerCapture(pointerId);
    return true;
  } catch {
    return false;
  }
}

export function isSwipeIgnoredTarget(
  target: EventTarget | null,
  host: HTMLElement
): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (node.matches(IGNORED_SELECTOR)) return true;
    if (node === host) return false;
    node = node.parentElement;
  }
  return false;
}

export function isWithinEdgeZone(
  host: HTMLElement,
  clientX: number,
  zone: SwipeEdgeZone | undefined
): boolean {
  if (zone === undefined) return true;
  const rect = host.getBoundingClientRect();
  const edge =
    zone.edge === 'inline-start'
      ? host.closest('[dir]')?.getAttribute('dir') === 'rtl'
        ? 'right'
        : 'left'
      : zone.edge;
  if (edge === 'left') return clientX - rect.left <= zone.sizePx;
  const rightEdge = rect.width > 0 ? rect.right : clientX + zone.sizePx + 1;
  return rightEdge - clientX <= zone.sizePx;
}

function isScrollableStyle(overflow: string): boolean {
  return overflow !== 'hidden' && overflow !== 'clip';
}

function blocksVerticalSwipe(
  el: HTMLElement,
  direction: 'up' | 'down'
): boolean {
  if (el.scrollHeight <= el.clientHeight) return false;
  const view = el.ownerDocument.defaultView;
  const overflowY = view ? view.getComputedStyle(el).overflowY : '';
  if (!isScrollableStyle(overflowY)) return false;
  if (direction === 'down') return el.scrollTop > 0;
  return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
}

function blocksHorizontalSwipe(
  el: HTMLElement,
  direction: 'left' | 'right'
): boolean {
  if (el.scrollWidth <= el.clientWidth) return false;
  const view = el.ownerDocument.defaultView;
  const overflowX = view ? view.getComputedStyle(el).overflowX : '';
  if (!isScrollableStyle(overflowX)) return false;
  if (direction === 'right') return el.scrollLeft > 0;
  return el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
}

function elementBlocksSwipe(
  el: HTMLElement,
  direction: SwipeDismissDirection
): boolean {
  return direction === 'down' || direction === 'up'
    ? blocksVerticalSwipe(el, direction)
    : blocksHorizontalSwipe(el, direction);
}

export function canEngageSwipeAtTarget(
  target: EventTarget | null,
  host: HTMLElement,
  direction: SwipeDismissDirection
): boolean {
  let node: HTMLElement | null =
    target instanceof HTMLElement
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (elementBlocksSwipe(node, direction)) return false;
    if (node === host) return true;
    node = node.parentElement;
  }
  return true;
}

export function measureSwipeSpan(
  element: HTMLElement | undefined,
  direction: SwipeDismissDirection
): number {
  if (element === undefined) return 0;
  const rect = element.getBoundingClientRect();
  return swipeAxis(direction) === 'y' ? rect.height : rect.width;
}

export function suppressNextClick(
  doc: Document,
  timers: TimersApi
): () => void {
  let stopTimer: (() => void) | null = null;
  let active = true;
  const blockClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    active = false;
    stopTimer?.();
    stopTimer = null;
  };
  doc.addEventListener('click', blockClick, { capture: true, once: true });
  const finish = (): void => {
    if (!active) return;
    active = false;
    stopTimer = null;
    doc.removeEventListener('click', blockClick, true);
  };
  if (timers !== undefined) {
    const id = timers.setTimeout(finish, 0);
    stopTimer = () => timers.clearTimeout(id);
  } else queueMicrotask(finish);
  return () => {
    active = false;
    doc.removeEventListener('click', blockClick, true);
    stopTimer?.();
    stopTimer = null;
  };
}

export type PendingDragFrame = {
  readonly transform: string;
  readonly progress: number;
};

function clearSwipeInlineStyles(
  el: HTMLElement | undefined,
  fadeElement: boolean | undefined
): void {
  if (el === undefined) return;
  el.style.transform = '';
  if (fadeElement === true) el.style.opacity = '';
}

function paintSwipeInlineFrame(args: {
  readonly target: HTMLElement;
  readonly frame: PendingDragFrame;
  readonly fadeElement: boolean | undefined;
  readonly onFrame?:
    | ((progress: number, transform: string) => void)
    | undefined;
}): void {
  args.target.style.transform = args.frame.transform;
  if (args.fadeElement === true) {
    args.target.style.opacity = String(swipeItemOpacity(args.frame.progress));
  }
  args.onFrame?.(args.frame.progress, args.frame.transform);
}

function requestSwipeFrame(
  hostEl: HTMLElement,
  framePort: FramePort | undefined,
  run: () => void
): (() => void) | null {
  const view = hostEl.ownerDocument.defaultView;
  const useRaf =
    framePort?.synchronizedWithPaint === true &&
    view !== null &&
    typeof view.requestAnimationFrame === 'function';
  if (!useRaf) {
    run();
    return null;
  }
  const id = view.requestAnimationFrame(run);
  return () => view.cancelAnimationFrame(id);
}

function swipeElementStyle(args: {
  readonly cssTransform: string | undefined;
  readonly fadeElement: boolean | undefined;
  readonly progress: number;
  readonly dismissDurationMs: number | undefined;
  readonly completeBeforeDismiss: boolean | undefined;
}): JSX.CSSProperties {
  if (args.cssTransform === undefined) return {};
  const timing: JSX.CSSProperties =
    args.dismissDurationMs === undefined
      ? {}
      : args.completeBeforeDismiss === true
        ? { 'transition-duration': `${args.dismissDurationMs}ms` }
        : { 'animation-duration': `${args.dismissDurationMs}ms` };
  return args.fadeElement === true
    ? {
        ...timing,
        transform: args.cssTransform,
        opacity: String(swipeItemOpacity(args.progress)),
      }
    : { ...timing, transform: args.cssTransform };
}

export const swipeDomFrame = {
  clear: clearSwipeInlineStyles,
  paint: paintSwipeInlineFrame,
  request: requestSwipeFrame,
  style: swipeElementStyle,
} as const;

export function shouldTouchBlockScroll(args: {
  readonly state: SwipeDismissState;
  readonly startTarget: EventTarget | null;
  readonly touch: Touch;
  readonly hostEl: HTMLElement;
  readonly options: SwipeDismissOptions;
}): boolean {
  if (args.state.phase === 'dragging') return true;
  if (args.state.phase !== 'pending') return false;
  const direction = swipeDirectionFromDelta(
    args.touch.clientX - args.state.start.x,
    args.touch.clientY - args.state.start.y,
    args.options.config?.slopPx
  );
  if (direction === null) return false;
  const allowed =
    args.options.directions().includes(direction) ||
    ((args.options.config?.rubberBandPx ?? 0) > 0 &&
      args.options.directions().includes(swipeOppositeDirection(direction)));
  if (!allowed) return false;
  return canEngageSwipeAtTarget(args.startTarget, args.hostEl, direction);
}

export function canStartSwipePointer(args: {
  readonly activePointerId: number | null;
  readonly options: SwipeDismissOptions;
  readonly hostEl: HTMLElement;
  readonly event: PointerEvent;
}): boolean {
  if (args.options.enabled?.() === false) return false;
  if (args.options.directions().length === 0) return false;
  if (args.activePointerId !== null) return false;
  if (args.event.pointerType === 'mouse' && args.event.button !== 0)
    return false;
  if (!isWithinEdgeZone(args.hostEl, args.event.clientX, args.options.edgeZone))
    return false;
  if (
    args.options.startGuard !== undefined &&
    !args.options.startGuard(args.event.target, args.hostEl)
  ) {
    return false;
  }
  return !isSwipeIgnoredTarget(args.event.target, args.hostEl);
}
