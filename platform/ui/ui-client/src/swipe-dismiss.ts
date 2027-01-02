import { deferredModule } from '@platform/async-shared/deferred';
import { foregroundInput } from '@platform/clock-client/display-refresh';
import {
  useOptionalClockContext,
  useOptionalFramePort,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { onCleanup } from 'solid-js';
import {
  type SwipeDismissAttrs,
  type SwipeDismissHandle,
  type SwipeDismissOptions,
  type SwipeProgressMeta,
  swipeDomFrame,
} from './swipe-dismiss-dom';
import {
  clearInlineDragStyles,
  clearTimers,
  createActiveDrag,
  createSwipeSignals,
  detachDocListeners,
  type SwipeRuntime,
} from './swipe-dismiss-state';
import { useOptionalReducedMotion } from './theme-context/index';

export type { SwipeDismissHandle, SwipeDismissOptions, SwipeProgressMeta };

// Nobody swipes before the opening screen has painted, so the pointer engine
// loads afterwards. A surface mounted before it arrives binds once it does.
const SWIPE_ENGINE = deferredModule(() => import('./swipe-dismiss-engine'));

/** Loads the swipe pointer engine now, for callers that swipe immediately. */
export const preloadSwipeDismiss = (): Promise<unknown> => SWIPE_ENGINE.load();

function bindWhenReady(rt: SwipeRuntime, hostEl: HTMLElement): () => void {
  const engine = SWIPE_ENGINE.peek();
  if (engine !== undefined) return engine.bindSwipeHost(rt, hostEl);
  let live = true;
  let release: (() => void) | undefined;
  SWIPE_ENGINE.load().then(
    (loaded) => {
      if (live) release = loaded.bindSwipeHost(rt, hostEl);
    },
    () => undefined
  );
  return () => {
    live = false;
    release?.();
  };
}

function resetSwipeOnDisable(rt: SwipeRuntime): void {
  detachDocListeners(rt.drag);
  clearTimers(rt.drag);
  clearInlineDragStyles(rt);
  rt.drag.pointerId = null;
  rt.drag.startTarget = null;
  rt.drag.cachedSpanPx = null;
  rt.drag.thresholdCrossed = false;
  rt.drag.state = { phase: 'idle' };
  rt.signals.setEngaged(false);
  rt.signals.setSwiping(false);
  rt.signals.setSettling(false);
  rt.signals.setDismissing(false);
  rt.signals.setDismissDurationMs(undefined);
  rt.signals.setTransform(undefined);
  rt.signals.setProgress(0);
}

export function useSwipeDismiss(
  options: SwipeDismissOptions
): SwipeDismissHandle {
  const time = useOptionalClockContext();
  const frame = useOptionalFramePort();
  const reduced = useOptionalReducedMotion();
  const signals = createSwipeSignals();
  const rt: SwipeRuntime = {
    drag: createActiveDrag(),
    signals,
    options,
    get timers() {
      return time?.timers;
    },
    frame,
    reducedMotion: () => reduced?.() === true,
  };
  createSteadyEffect(signals.host, (hostEl) =>
    hostEl === undefined ? undefined : bindWhenReady(rt, hostEl)
  );
  createSteadyEffect(
    () => options.enabled?.() !== false,
    (isEnabled) => {
      if (!isEnabled) resetSwipeOnDisable(rt);
    }
  );
  createSteadyEffect(
    () => signals.swiping() || signals.settling() || signals.dismissing(),
    (active) => (active ? foregroundInput()?.hold() : undefined)
  );
  onCleanup(() => {
    detachDocListeners(rt.drag);
    clearTimers(rt.drag);
    rt.drag.stopClickSuppress?.();
    signals.setEngaged(false);
  });
  const attrs = (): SwipeDismissAttrs => ({
    'data-swiping': signals.swiping() ? '' : undefined,
    'data-swipe-settling': signals.settling() ? '' : undefined,
    'data-swipe-dismissing': signals.dismissing() ? '' : undefined,
    'data-swipe-engaged': signals.engaged() ? '' : undefined,
  });
  return {
    ref: signals.setHost,
    surfaceRef: signals.setSurface,
    swiping: signals.swiping,
    settling: signals.settling,
    dismissing: signals.dismissing,
    progress: signals.progress,
    style: () =>
      swipeDomFrame.style({
        cssTransform: signals.transform(),
        fadeElement: options.fadeElement,
        progress: signals.progress(),
        dismissDurationMs: signals.dismissDurationMs(),
        completeBeforeDismiss: options.completeBeforeDismiss,
      }),
    attrs,
  };
}
