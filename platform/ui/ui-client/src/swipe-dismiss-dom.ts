import type { FramePort } from '@platform/clock-client/solid';
import {
  type SwipeDismissConfig,
  type SwipeDismissDirection,
  swipeItemOpacity,
} from '@platform/ui-shared/escape-dismiss-stack';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';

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
