// @io-wall-ok timers

import {
  moveSwipe,
  type SwipeDismissConfig,
  type SwipeDismissState,
  shouldDismissSwipe,
  startSwipe,
  swipeProgress,
  swipeTransformCss,
} from '@platform/ui-shared/swipe-gesture';
import { swipeDismissDurationMs } from '@platform/ui-shared/swipe-physics';
import { type PendingDragFrame, swipeDomFrame } from './swipe-dismiss-dom';
import {
  canEngageSwipeAtTarget,
  canStartSwipePointer,
  capturePointerSafely,
  measureSwipeSpan,
  releasePointerSafely,
  shouldTouchBlockScroll,
  suppressNextClick,
} from './swipe-dismiss-pointer';
import {
  buildConfig,
  cancelDragRaf,
  clearInlineDragStyles,
  clearTimers,
  detachDocListeners,
  type SwipeRuntime,
} from './swipe-dismiss-state';

const SETTLE_DURATION_MS = 240;
const DISMISS_RECOVERY_MS = 250;

function paintImperativeFrame(
  rt: SwipeRuntime,
  hostEl: HTMLElement,
  frame: PendingDragFrame
): void {
  swipeDomFrame.paint({
    target: rt.signals.surface() ?? hostEl,
    frame,
    fadeElement: rt.options.fadeElement,
    onFrame: rt.options.onFrame,
  });
}

function scheduleImperativeFrame(
  rt: SwipeRuntime,
  hostEl: HTMLElement,
  next: PendingDragFrame
): void {
  rt.drag.pendingFrame = next;
  if (rt.drag.cancelRaf !== null) return;
  rt.drag.cancelRaf = swipeDomFrame.request(hostEl, rt.frame, () => {
    rt.drag.cancelRaf = null;
    const pending = rt.drag.pendingFrame;
    rt.drag.pendingFrame = null;
    if (pending !== null) paintImperativeFrame(rt, hostEl, pending);
  });
}

function resetVisuals(rt: SwipeRuntime, withSettle: boolean): void {
  clearTimers(rt.drag);
  rt.signals.setSwiping(false);
  rt.signals.setDismissing(false);
  rt.signals.setDismissDurationMs(undefined);
  rt.signals.setTransform(undefined);
  rt.signals.setProgress(0);
  const timers = rt.timers;
  if (!withSettle || timers === undefined || rt.reducedMotion()) {
    clearInlineDragStyles(rt);
    rt.signals.setSettling(false);
    rt.options.onProgress?.(0, false);
    return;
  }
  rt.signals.setSettling(true);
  clearInlineDragStyles(rt);
  rt.options.onProgress?.(0, true);
  const id = timers.setTimeout(() => {
    rt.drag.stopSettleTimer = null;
    rt.signals.setSettling(false);
    rt.options.onProgress?.(0, false);
  }, SETTLE_DURATION_MS);
  rt.drag.stopSettleTimer = () => timers.clearTimeout(id);
}

function commitSwipeDismiss(
  rt: SwipeRuntime,
  prev: Extract<SwipeDismissState, { phase: 'dragging' }>,
  cfg: SwipeDismissConfig
): void {
  const { drag, options, timers } = rt;
  clearTimers(drag);
  const durationMs = swipeDismissDurationMs(
    prev.offset,
    prev.spanPx,
    prev.velocity,
    cfg.fallbackSpanPx
  );
  rt.signals.setSwiping(false);
  rt.signals.setSettling(false);
  rt.signals.setDismissing(true);
  rt.signals.setDismissDurationMs(durationMs);
  if (
    options.completeBeforeDismiss === true &&
    rt.frame?.synchronizedWithPaint === true &&
    timers !== undefined &&
    !rt.reducedMotion()
  ) {
    rt.signals.setTransform(swipeTransformCss(prev.direction, prev.spanPx));
    rt.signals.setProgress(1);
    options.onProgress?.(1, true, { dismissing: true, durationMs });
    const id = timers.setTimeout(() => {
      drag.stopDismissTimer = null;
      options.onDismiss();
      if (options.enabled?.() === false) return;
      const recoverId = timers.setTimeout(() => {
        drag.stopDismissTimer = null;
        resetVisuals(rt, false);
        rt.signals.setEngaged(false);
      }, DISMISS_RECOVERY_MS);
      drag.stopDismissTimer = () => timers.clearTimeout(recoverId);
    }, durationMs);
    drag.stopDismissTimer = () => timers.clearTimeout(id);
    return;
  }
  const progress = swipeProgress(prev.offset, prev.spanPx, cfg.fallbackSpanPx);
  rt.signals.setTransform(swipeTransformCss(prev.direction, prev.offset));
  rt.signals.setProgress(progress);
  options.onProgress?.(progress, false, { dismissing: true, durationMs });
  options.onDismiss();
}

function finishDrag(
  rt: SwipeRuntime,
  hostEl: HTMLElement,
  commit: boolean
): void {
  const { drag, options, timers } = rt;
  const pending = drag.pendingFrame;
  cancelDragRaf(drag);
  if (pending !== null) paintImperativeFrame(rt, hostEl, pending);
  const pointerId = drag.pointerId;
  const prev = drag.state;
  drag.pointerId = null;
  drag.startTarget = null;
  drag.state = { phase: 'idle' };
  drag.cachedSpanPx = null;
  drag.thresholdCrossed = false;
  detachDocListeners(drag);
  if (pointerId !== null) releasePointerSafely(hostEl, pointerId);
  if (prev.phase !== 'dragging') return;
  drag.stopClickSuppress?.();
  drag.stopClickSuppress = suppressNextClick(hostEl.ownerDocument, timers);
  const cfg = buildConfig(options);
  if (commit && shouldDismissSwipe(prev, cfg)) {
    commitSwipeDismiss(rt, prev, cfg);
    return;
  }
  resetVisuals(rt, prev.offset !== 0);
}

function applyPointerMove(
  rt: SwipeRuntime,
  hostEl: HTMLElement,
  event: PointerEvent
): void {
  const { drag, signals, options } = rt;
  if (drag.pointerId !== event.pointerId) return;
  const prevPhase = drag.state.phase;
  const targetSurface = signals.surface() ?? hostEl;
  const cfg = buildConfig(options);
  const next = moveSwipe(
    drag.state,
    { x: event.clientX, y: event.clientY, timeMs: event.timeStamp },
    cfg,
    {
      spanPx: (dir) => {
        const span = drag.cachedSpanPx ?? measureSwipeSpan(targetSurface, dir);
        drag.cachedSpanPx = span;
        return span;
      },
      canEngage: (dir) => canEngageSwipeAtTarget(drag.startTarget, hostEl, dir),
    }
  );
  drag.state = next;
  if (next.phase === 'rejected') drag.stopDocListeners?.('moves');
  if (next.phase !== 'dragging') return;
  const nextProgress = swipeProgress(
    next.offset,
    next.spanPx,
    options.config?.fallbackSpanPx
  );
  const nextTransform = swipeTransformCss(next.direction, next.offset);
  if (prevPhase !== 'dragging') {
    capturePointerSafely(hostEl, event.pointerId);
    signals.setEngaged(true);
    signals.setSwiping(true);
    signals.setSettling(false);
    signals.setDismissing(false);
    options.onProgress?.(nextProgress, false);
  }
  const crossed = shouldDismissSwipe(next, cfg);
  if (crossed !== drag.thresholdCrossed) {
    drag.thresholdCrossed = crossed;
    options.onThresholdChange?.(crossed);
  }
  scheduleImperativeFrame(rt, hostEl, {
    transform: nextTransform,
    progress: nextProgress,
  });
}

function attachDocListeners(rt: SwipeRuntime, hostEl: HTMLElement): void {
  const doc = hostEl.ownerDocument;
  const onMove = (event: PointerEvent): void =>
    applyPointerMove(rt, hostEl, event);
  const onTouchMove = (event: TouchEvent): void => {
    const touch = event.touches[0];
    if (
      touch !== undefined &&
      shouldTouchBlockScroll({
        state: rt.drag.state,
        startTarget: rt.drag.startTarget,
        touch,
        hostEl,
        options: rt.options,
      })
    )
      event.preventDefault();
  };
  const onUp = (event: PointerEvent): void => {
    if (rt.drag.pointerId === event.pointerId) finishDrag(rt, hostEl, true);
  };
  const onCancel = (event: PointerEvent): void => {
    if (rt.drag.pointerId === event.pointerId) finishDrag(rt, hostEl, false);
  };
  doc.addEventListener('pointermove', onMove, { passive: true });
  doc.addEventListener('touchmove', onTouchMove, { passive: false });
  doc.addEventListener('pointerup', onUp, { passive: true });
  doc.addEventListener('pointercancel', onCancel, { passive: true });
  rt.drag.stopDocListeners = (scope) => {
    doc.removeEventListener('pointermove', onMove);
    doc.removeEventListener('touchmove', onTouchMove);
    if (scope === 'moves') return;
    doc.removeEventListener('pointerup', onUp);
    doc.removeEventListener('pointercancel', onCancel);
  };
}

export function bindSwipeHost(
  rt: SwipeRuntime,
  hostEl: HTMLElement
): () => void {
  const onDown = (event: PointerEvent): void => {
    if (
      !canStartSwipePointer({
        activePointerId: rt.drag.pointerId,
        options: rt.options,
        hostEl,
        event,
      })
    )
      return;
    clearTimers(rt.drag);
    rt.signals.setSettling(false);
    rt.signals.setDismissing(false);
    rt.signals.setDismissDurationMs(undefined);
    rt.drag.pointerId = event.pointerId;
    rt.drag.startTarget = event.target;
    rt.drag.cachedSpanPx = null;
    rt.drag.thresholdCrossed = false;
    rt.drag.state = startSwipe({
      x: event.clientX,
      y: event.clientY,
      timeMs: event.timeStamp,
    });
    attachDocListeners(rt, hostEl);
  };
  hostEl.addEventListener('pointerdown', onDown, { passive: true });
  return () => {
    hostEl.removeEventListener('pointerdown', onDown);
    detachDocListeners(rt.drag);
    clearTimers(rt.drag);
    rt.drag.stopClickSuppress?.();
    rt.drag.stopClickSuppress = null;
    rt.drag.pointerId = null;
    rt.drag.startTarget = null;
    rt.drag.cachedSpanPx = null;
    rt.drag.thresholdCrossed = false;
    rt.drag.state = { phase: 'idle' };
  };
}
