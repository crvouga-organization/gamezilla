import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
import {
  completePullRefresh,
  finishPullSettle,
  isDownwardPullDelta,
  movePull,
  type PullToRefreshConfig,
  type PullToRefreshPhase,
  type PullToRefreshState,
  pullOffsetPx,
  pullTransformCss,
  releasePull,
  startPull,
} from '@pkgs/ui-root-shared-ts/pull-to-refresh';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createSignal,
  onCleanup,
  type Setter,
} from 'solid-js';
import { useScreenActive } from '../screen-focus/index';
import {
  type UiCuePort,
  useOptionalReducedMotion,
  useUiCue,
} from '../theme-context/index';
import type { ScreenRefreshHandler } from './context';

const MAX_ANCESTOR_DEPTH = 32;
const MIN_REFRESH_MS = 350;
const SETTLE_DURATION_MS = 180;
const SCROLL_TOP_TOLERANCE_PX = 1;

const IGNORED_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [role="slider"], [draggable="true"], [data-pull-refresh-ignore], [data-swipe-ignore], [data-game-board], canvas';
const OVERLAY_SELECTOR =
  '[data-component="ModalContent"], [data-component="Popover"], [data-component="ContextMenu"], [data-component="FloatingPanel"]';

const claimedDownEvents = new WeakSet<PointerEvent>();

type TimersApi = ReturnType<typeof useOptionalTimers>;

export type UsePullToRefreshOptions = {
  readonly onRefresh: Accessor<ScreenRefreshHandler | undefined>;
  readonly enabled?: Accessor<boolean> | undefined;
  readonly config?: PullToRefreshConfig | undefined;
};

export type PullToRefreshContentAttrs = {
  readonly 'data-pulling'?: '' | undefined;
  readonly 'data-pull-settling'?: '' | undefined;
  readonly 'data-pull-refreshing'?: '' | undefined;
};

export type PullToRefreshHostAttrs = {
  readonly 'data-pull-refresh-phase'?: PullToRefreshPhase | undefined;
};

export type PullToRefreshHandle = {
  readonly ref: (element: HTMLElement | undefined) => void;
  readonly phase: Accessor<PullToRefreshPhase>;
  readonly distance: Accessor<number>;
  readonly progress: Accessor<number>;
  readonly armed: Accessor<boolean>;
  readonly visible: Accessor<boolean>;
  readonly refreshing: Accessor<boolean>;
  readonly contentStyle: Accessor<JSX.CSSProperties | undefined>;
  readonly contentAttrs: Accessor<PullToRefreshContentAttrs>;
  readonly hostAttrs: Accessor<PullToRefreshHostAttrs>;
};

type PullSignals = {
  readonly setPhase: Setter<PullToRefreshPhase>;
  readonly setDistance: Setter<number>;
  readonly setProgress: Setter<number>;
  readonly setArmed: Setter<boolean>;
};

type ActivePull = {
  pointerId: number | null;
  startTarget: EventTarget | null;
  state: PullToRefreshState;
  refreshGeneration: number;
  stopDocListeners: (() => void) | null;
  stopClickSuppress: (() => void) | null;
  stopSettleTimer: (() => void) | null;
  stopMinDelayTimer: (() => void) | null;
};

type PullRuntime = {
  readonly active: ActivePull;
  readonly signals: PullSignals;
  readonly options: UsePullToRefreshOptions;
  readonly timers: TimersApi;
  readonly cue: UiCuePort;
  readonly reducedMotion: () => boolean;
};

function capturePointerSafely(el: HTMLElement, pointerId: number): void {
  if (typeof el.setPointerCapture !== 'function') return;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Synthetic or already-released pointers cannot be captured.
  }
}

function releasePointerSafely(el: HTMLElement, pointerId: number): void {
  if (typeof el.releasePointerCapture !== 'function') return;
  try {
    el.releasePointerCapture(pointerId);
  } catch {
    // Ignore when pointer was never captured or already released.
  }
}

function isMouseOnScrollbar(host: HTMLElement, event: PointerEvent): boolean {
  if (event.pointerType !== 'mouse' || host.clientWidth <= 0) return false;
  const rect = host.getBoundingClientRect();
  return rect.width > host.clientWidth && event.clientX >= rect.left + host.clientWidth;
}

function isMouseSelectableText(node: Element, pointerType: string): boolean {
  if (pointerType !== 'mouse') return false;
  const view = node.ownerDocument.defaultView;
  if (view === null) return false;
  return view.getComputedStyle(node).userSelect === 'text';
}

function isPullIgnoredTarget(
  target: EventTarget | null,
  host: HTMLElement,
  pointerType: string
): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (node.matches(IGNORED_SELECTOR)) return true;
    if (node !== host && node.matches(OVERLAY_SELECTOR)) return true;
    if (isMouseSelectableText(node, pointerType)) return true;
    if (node === host) return false;
    node = node.parentElement;
  }
  return false;
}

function canEngageAtScrollTop(
  target: EventTarget | null,
  host: HTMLElement
): boolean {
  if (host.scrollTop > SCROLL_TOP_TOLERANCE_PX) return false;
  let node: HTMLElement | null =
    target instanceof HTMLElement
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (node.scrollTop > SCROLL_TOP_TOLERANCE_PX) return false;
    if (node === host) return true;
    node = node.parentElement;
  }
  return true;
}

function suppressNextClick(doc: Document, timers: TimersApi): () => void {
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
  } else {
    queueMicrotask(finish);
  }
  return () => {
    active = false;
    doc.removeEventListener('click', blockClick, true);
    stopTimer?.();
    stopTimer = null;
  };
}

function syncSignals(signals: PullSignals, state: PullToRefreshState): void {
  signals.setPhase(state.phase);
  signals.setDistance(pullOffsetPx(state));
  if (state.phase === 'pulling') {
    signals.setProgress(state.progress);
    signals.setArmed(state.armed);
    return;
  }
  if (state.phase === 'refreshing') {
    signals.setProgress(1);
    signals.setArmed(true);
    return;
  }
  signals.setProgress(0);
  signals.setArmed(false);
}

function clearTimers(active: ActivePull): void {
  active.stopSettleTimer?.();
  active.stopSettleTimer = null;
  active.stopMinDelayTimer?.();
  active.stopMinDelayTimer = null;
}

function detachDocListeners(active: ActivePull): void {
  active.stopDocListeners?.();
  active.stopDocListeners = null;
}

function scheduleSettleFinish(rt: PullRuntime): void {
  rt.active.stopSettleTimer?.();
  rt.active.stopSettleTimer = null;
  const finish = (): void => {
    rt.active.stopSettleTimer = null;
    rt.active.state = finishPullSettle(rt.active.state);
    syncSignals(rt.signals, rt.active.state);
  };
  if (rt.reducedMotion() || rt.timers === undefined) {
    finish();
    return;
  }
  const id = rt.timers.setTimeout(finish, SETTLE_DURATION_MS);
  rt.active.stopSettleTimer = () => rt.timers?.clearTimeout(id);
}

function waitMinimumRefresh(rt: PullRuntime): Promise<void> {
  if (rt.timers === undefined) return Promise.resolve();
  return new Promise((resolve) => {
    const id = rt.timers?.setTimeout(() => {
      rt.active.stopMinDelayTimer = null;
      resolve();
    }, MIN_REFRESH_MS);
    rt.active.stopMinDelayTimer = () => {
      if (id !== undefined) rt.timers?.clearTimeout(id);
      resolve();
    };
  });
}

function invokeRefresh(handler: ScreenRefreshHandler | undefined): Promise<void> {
  if (handler === undefined) return Promise.resolve();
  try {
    return Promise.resolve(handler());
  } catch (error) {
    return Promise.reject(error);
  }
}

function runRefresh(
  rt: PullRuntime,
  handler: ScreenRefreshHandler | undefined
): void {
  const generation = ++rt.active.refreshGeneration;
  rt.cue('retry');
  const work = invokeRefresh(handler);
  void Promise.allSettled([work, waitMinimumRefresh(rt)]).then(() => {
    if (rt.active.refreshGeneration !== generation) return;
    rt.active.state = completePullRefresh(rt.active.state);
    syncSignals(rt.signals, rt.active.state);
    scheduleSettleFinish(rt);
  });
}

function finishDrag(
  rt: PullRuntime,
  hostEl: HTMLElement,
  commit: boolean
): void {
  const { active, options, timers } = rt;
  const pointerId = active.pointerId;
  const prev = active.state;
  active.pointerId = null;
  active.startTarget = null;
  detachDocListeners(active);
  if (pointerId !== null) releasePointerSafely(hostEl, pointerId);
  if (prev.phase !== 'pulling') {
    if (prev.phase === 'pending' || prev.phase === 'rejected') {
      active.state = { phase: 'idle' };
      syncSignals(rt.signals, active.state);
    }
    return;
  }
  if (prev.distance > 0) {
    active.stopClickSuppress?.();
    active.stopClickSuppress = suppressNextClick(hostEl.ownerDocument, timers);
  }
  const released = releasePull(prev, commit, options.config);
  active.state = released.next;
  syncSignals(rt.signals, released.next);
  if (released.trigger) {
    runRefresh(rt, options.onRefresh());
    return;
  }
  if (released.next.phase === 'settling') {
    scheduleSettleFinish(rt);
  }
}

function applyPointerMove(
  rt: PullRuntime,
  hostEl: HTMLElement,
  event: PointerEvent
): void {
  const { active, options } = rt;
  if (active.pointerId !== event.pointerId) return;
  const prev = active.state;
  const next = movePull(
    prev,
    { x: event.clientX, y: event.clientY },
    options.config,
    () => canEngageAtScrollTop(active.startTarget, hostEl)
  );
  active.state = next;
  if (next.phase === 'rejected') {
    detachDocListeners(active);
    active.pointerId = null;
    active.startTarget = null;
    active.state = { phase: 'idle' };
    syncSignals(rt.signals, active.state);
    return;
  }
  if (next.phase !== 'pulling') return;
  if (prev.phase !== 'pulling') {
    capturePointerSafely(hostEl, event.pointerId);
  }
  const wasArmed = prev.phase === 'pulling' && prev.armed;
  if (!wasArmed && next.armed) {
    rt.cue('tick');
  }
  syncSignals(rt.signals, next);
}

function shouldPreventTouchScroll(
  rt: PullRuntime,
  touch: Touch,
  hostEl: HTMLElement
): boolean {
  const { state, startTarget } = rt.active;
  if (state.phase === 'pulling') return true;
  if (state.phase !== 'pending') return false;
  const dx = touch.clientX - state.start.x;
  const dy = touch.clientY - state.start.y;
  if (dy <= 0 || dy <= Math.abs(dx)) return false;
  const verdict = isDownwardPullDelta(dx, dy, rt.options.config?.slopPx);
  if (verdict === 'reject') return false;
  return canEngageAtScrollTop(startTarget, hostEl);
}

function attachDocListeners(rt: PullRuntime, hostEl: HTMLElement): void {
  const doc = hostEl.ownerDocument;
  const onMove = (event: PointerEvent): void =>
    applyPointerMove(rt, hostEl, event);
  const onTouchMove = (event: TouchEvent): void => {
    const touch = event.touches[0];
    if (touch !== undefined && shouldPreventTouchScroll(rt, touch, hostEl)) {
      event.preventDefault();
    }
  };
  const onUp = (event: PointerEvent): void => {
    if (rt.active.pointerId === event.pointerId) finishDrag(rt, hostEl, true);
  };
  const onCancel = (event: PointerEvent): void => {
    if (rt.active.pointerId === event.pointerId) finishDrag(rt, hostEl, false);
  };
  doc.addEventListener('pointermove', onMove);
  doc.addEventListener('touchmove', onTouchMove, { passive: false });
  doc.addEventListener('pointerup', onUp);
  doc.addEventListener('pointercancel', onCancel);
  rt.active.stopDocListeners = () => {
    doc.removeEventListener('pointermove', onMove);
    doc.removeEventListener('touchmove', onTouchMove);
    doc.removeEventListener('pointerup', onUp);
    doc.removeEventListener('pointercancel', onCancel);
  };
}

function canStartPull(
  rt: PullRuntime,
  hostEl: HTMLElement,
  event: PointerEvent
): boolean {
  if (claimedDownEvents.has(event)) return false;
  if (rt.options.onRefresh() === undefined) return false;
  if (rt.active.pointerId !== null) return false;
  if (rt.active.state.phase === 'refreshing') return false;
  if (event.isPrimary === false) return false;
  if (event.pointerType === 'mouse' && event.button !== 0) return false;
  if (isMouseOnScrollbar(hostEl, event)) return false;
  if (isPullIgnoredTarget(event.target, hostEl, event.pointerType)) {
    return false;
  }
  return canEngageAtScrollTop(event.target, hostEl);
}

function resetPull(rt: PullRuntime): void {
  rt.active.refreshGeneration += 1;
  detachDocListeners(rt.active);
  clearTimers(rt.active);
  rt.active.stopClickSuppress?.();
  rt.active.stopClickSuppress = null;
  rt.active.pointerId = null;
  rt.active.startTarget = null;
  rt.active.state = { phase: 'idle' };
  syncSignals(rt.signals, rt.active.state);
}

function bindPullHost(rt: PullRuntime, hostEl: HTMLElement): () => void {
  const onDown = (event: PointerEvent): void => {
    if (!canStartPull(rt, hostEl, event)) return;
    claimedDownEvents.add(event);
    rt.active.stopSettleTimer?.();
    rt.active.stopSettleTimer = null;
    rt.active.pointerId = event.pointerId;
    rt.active.startTarget = event.target;
    rt.active.state = startPull({ x: event.clientX, y: event.clientY });
    attachDocListeners(rt, hostEl);
  };
  hostEl.addEventListener('pointerdown', onDown);
  return () => {
    hostEl.removeEventListener('pointerdown', onDown);
    resetPull(rt);
  };
}

function contentTransformStyle(distance: number): JSX.CSSProperties | undefined {
  const transform = pullTransformCss(distance);
  return transform === undefined ? undefined : { transform };
}

/**
 * Attaches pull-to-refresh gesture handling to a scrollable or screen-body
 * host element. Only engages when every vertical scroller from the pointer
 * target up to the host is at `scrollTop <= 1`, rejects horizontal and upward
 * gestures, and holds the indicator briefly while `onRefresh` settles.
 */
export function usePullToRefresh(
  options: UsePullToRefreshOptions
): PullToRefreshHandle {
  const timers = useOptionalTimers();
  const cue = useUiCue();
  const reducedMotion = useOptionalReducedMotion();
  const screenActive = useScreenActive();
  const [host, setHost] = createSignal<HTMLElement | undefined>();
  const [phase, setPhase] = createSignal<PullToRefreshPhase>('idle');
  const [distance, setDistance] = createSignal(0);
  const [progress, setProgress] = createSignal(0);
  const [armed, setArmed] = createSignal(false);
  const rt: PullRuntime = {
    active: {
      pointerId: null,
      startTarget: null,
      state: { phase: 'idle' },
      refreshGeneration: 0,
      stopDocListeners: null,
      stopClickSuppress: null,
      stopSettleTimer: null,
      stopMinDelayTimer: null,
    },
    signals: { setPhase, setDistance, setProgress, setArmed },
    options,
    timers,
    cue,
    reducedMotion: () => reducedMotion?.() === true,
  };

  const isEnabled = (): boolean =>
    screenActive() &&
    options.enabled?.() !== false &&
    options.onRefresh() !== undefined;

  createEffect(
    () => (isEnabled() ? host() : undefined),
    (hostEl) => {
      if (hostEl === undefined) {
        resetPull(rt);
        return undefined;
      }
      return bindPullHost(rt, hostEl);
    }
  );

  onCleanup(() => resetPull(rt));

  const visible = (): boolean => {
    const current = phase();
    return (
      current === 'pulling' ||
      current === 'refreshing' ||
      current === 'settling'
    );
  };

  return {
    ref: setHost,
    phase,
    distance,
    progress,
    armed,
    visible,
    refreshing: () => phase() === 'refreshing',
    contentStyle: () => contentTransformStyle(distance()),
    contentAttrs: () => ({
      'data-pulling': phase() === 'pulling' ? '' : undefined,
      'data-pull-settling': phase() === 'settling' ? '' : undefined,
      'data-pull-refreshing': phase() === 'refreshing' ? '' : undefined,
    }),
    hostAttrs: () => ({
      'data-pull-refresh-phase': phase() === 'idle' ? undefined : phase(),
    }),
  };
}
