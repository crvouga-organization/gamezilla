import type {
  ClockContextValue,
  FramePort,
} from '@platform/clock-client/solid';
import type {
  SwipeDismissConfig,
  SwipeDismissState,
} from '@platform/ui-shared/escape-dismiss-stack';
import { type Accessor, createSignal, type Setter, untrack } from 'solid-js';
import {
  type PendingDragFrame,
  type SwipeDismissOptions,
  swipeDomFrame,
} from './swipe-dismiss-dom';

// Swipe state the hook owns from the first render. The pointer engine that
// drives it (swipe-dismiss-engine) arrives after first paint.

export type TimersApi = ClockContextValue['timers'] | undefined;

export type SwipeSignals = {
  readonly host: Accessor<HTMLElement | undefined>;
  readonly setHost: Setter<HTMLElement | undefined>;
  readonly surface: Accessor<HTMLElement | undefined>;
  readonly setSurface: Setter<HTMLElement | undefined>;
  readonly swiping: Accessor<boolean>;
  readonly setSwiping: Setter<boolean>;
  readonly settling: Accessor<boolean>;
  readonly setSettling: Setter<boolean>;
  readonly dismissing: Accessor<boolean>;
  readonly setDismissing: Setter<boolean>;
  readonly engaged: Accessor<boolean>;
  readonly setEngaged: Setter<boolean>;
  readonly transform: Accessor<string | undefined>;
  readonly setTransform: Setter<string | undefined>;
  readonly progress: Accessor<number>;
  readonly setProgress: Setter<number>;
  readonly dismissDurationMs: Accessor<number | undefined>;
  readonly setDismissDurationMs: Setter<number | undefined>;
};

export type ActiveDrag = {
  pointerId: number | null;
  startTarget: EventTarget | null;
  state: SwipeDismissState;
  cachedSpanPx: number | null;
  thresholdCrossed: boolean;
  pendingFrame: PendingDragFrame | null;
  cancelRaf: (() => void) | null;
  stopDocListeners: ((scope: 'moves' | 'all') => void) | null;
  stopClickSuppress: (() => void) | null;
  stopSettleTimer: (() => void) | null;
  stopDismissTimer: (() => void) | null;
};

export type SwipeRuntime = {
  readonly drag: ActiveDrag;
  readonly signals: SwipeSignals;
  readonly options: SwipeDismissOptions;
  readonly timers: TimersApi;
  readonly frame: FramePort | undefined;
  readonly reducedMotion: () => boolean;
};

export function createActiveDrag(): ActiveDrag {
  return {
    pointerId: null,
    startTarget: null,
    state: { phase: 'idle' },
    cachedSpanPx: null,
    thresholdCrossed: false,
    pendingFrame: null,
    cancelRaf: null,
    stopDocListeners: null,
    stopClickSuppress: null,
    stopSettleTimer: null,
    stopDismissTimer: null,
  };
}

export function createSwipeSignals(): SwipeSignals {
  const [host, setHost] = createSignal<HTMLElement | undefined>();
  const [surface, setSurface] = createSignal<HTMLElement | undefined>();
  const [swiping, setSwiping] = createSignal(false);
  const [settling, setSettling] = createSignal(false);
  const [dismissing, setDismissing] = createSignal(false);
  const [engaged, setEngaged] = createSignal(false);
  const [transform, setTransform] = createSignal<string | undefined>();
  const [progress, setProgress] = createSignal(0);
  const [dismissDurationMs, setDismissDurationMs] = createSignal<
    number | undefined
  >(undefined);
  return {
    host,
    setHost,
    surface,
    setSurface,
    swiping,
    setSwiping,
    settling,
    setSettling,
    dismissing,
    setDismissing,
    engaged,
    setEngaged,
    transform,
    setTransform,
    progress,
    setProgress,
    dismissDurationMs,
    setDismissDurationMs,
  };
}

export function buildConfig(options: SwipeDismissOptions): SwipeDismissConfig {
  return { ...options.config, directions: options.directions() };
}

export function cancelDragRaf(drag: ActiveDrag): void {
  drag.cancelRaf?.();
  drag.cancelRaf = null;
  drag.pendingFrame = null;
}

export function clearTimers(drag: ActiveDrag): void {
  cancelDragRaf(drag);
  drag.stopSettleTimer?.();
  drag.stopSettleTimer = null;
  drag.stopDismissTimer?.();
  drag.stopDismissTimer = null;
}

export function detachDocListeners(drag: ActiveDrag): void {
  drag.stopDocListeners?.('all');
  drag.stopDocListeners = null;
}

export function clearInlineDragStyles(rt: SwipeRuntime): void {
  swipeDomFrame.clear(
    untrack(rt.signals.surface) ?? untrack(rt.signals.host),
    rt.options.fadeElement
  );
}
