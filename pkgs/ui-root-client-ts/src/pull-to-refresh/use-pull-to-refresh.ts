import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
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
import { type Toaster, useToast } from '../toaster/index';
import {
  advancePullSettle,
  cancelPull,
  commitPull,
  isDownwardPullDelta,
  movePull,
  type PullToRefreshConfig,
  type PullToRefreshPhase,
  type PullToRefreshState,
  pullTransformCss,
  type ScreenRefreshHandler,
  startPull,
} from './state';

const MIN_REFRESH_MS = 800;
const SETTLE_DURATION_MS = 180;
const MAX_ANCESTOR_DEPTH = 32;
const SCROLL_TOP_TOLERANCE_PX = 1;
const IGNORED_SELECTOR =
  'button, a, [role="button"], [role="switch"], input, textarea, select, [contenteditable="true"], [role="slider"], [draggable="true"], [data-pull-refresh-ignore], [data-swipe-ignore], [data-game-board], canvas';
const OVERLAY_SELECTOR =
  '[data-component="ModalContent"], [data-component="Popover"], [data-component="ContextMenu"], [data-component="FloatingPanel"]';

const claimedDownEvents = new WeakSet<PointerEvent>();
type TimersApi = ReturnType<typeof useOptionalTimers>;

export type UsePullToRefreshOptions = {
  readonly onRefresh: Accessor<ScreenRefreshHandler | undefined>;
  readonly enabled?: Accessor<boolean> | undefined;
  readonly config?: PullToRefreshConfig | undefined;
  readonly refreshFailedLabel?: (() => string) | undefined;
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
  pointerType: string;
  startClientX: number;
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
  readonly toast: Toaster;
  readonly refreshFailedLabel: () => string;
  readonly reducedMotion: () => boolean;
};

function setCaptureSafely(
  el: HTMLElement,
  pointerId: number,
  mode: 'capture' | 'release'
): void {
  const method =
    mode === 'capture' ? el.setPointerCapture : el.releasePointerCapture;
  if (typeof method !== 'function') return;
  try {
    method.call(el, pointerId);
  } catch {
    return;
  }
}

function isMouseOnScrollbar(
  host: HTMLElement,
  clientX: number,
  pointerType: string
): boolean {
  if (pointerType !== 'mouse' || host.clientWidth <= 0) return false;
  const { left, width } = host.getBoundingClientRect();
  return width > host.clientWidth && clientX >= left + host.clientWidth;
}

function isPullIgnoredTarget(
  target: EventTarget | null,
  host: HTMLElement
): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (node.matches(IGNORED_SELECTOR)) return true;
    if (node !== host && node.matches(OVERLAY_SELECTOR)) return true;
    if (node === host) return false;
    node = node.parentElement;
  }
  return false;
}

function hasSelectableMouseTextTarget(
  target: EventTarget | null,
  host: HTMLElement,
  pointerType: string
): boolean {
  const view = pointerType === 'mouse' ? host.ownerDocument.defaultView : null;
  if (view === null) return false;
  let node: Element | null = target instanceof Element ? target : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (view.getComputedStyle(node).userSelect === 'text') return true;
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
  signals.setDistance(
    state.phase === 'pulling' || state.phase === 'refreshing'
      ? state.distance
      : 0
  );
  if (state.phase === 'pulling') {
    signals.setProgress(state.progress);
    signals.setArmed(state.armed);
    return;
  }
  signals.setProgress(state.phase === 'refreshing' ? 1 : 0);
  signals.setArmed(state.phase === 'refreshing');
}

function scheduleSettleFinish(rt: PullRuntime): void {
  runCleanup(rt.active, 'stopSettleTimer');
  const finish = (): void => {
    rt.active.stopSettleTimer = null;
    rt.active.state = advancePullSettle(rt.active.state);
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

function invokeRefresh(
  handler: ScreenRefreshHandler | undefined
): Promise<void> {
  if (handler === undefined) return Promise.resolve();
  try {
    return Promise.resolve(handler());
  } catch (error) {
    return Promise.reject(
      error instanceof Error ? error : new Error(String(error))
    );
  }
}

function runRefresh(
  rt: PullRuntime,
  handler: ScreenRefreshHandler | undefined
): void {
  const generation = ++rt.active.refreshGeneration;
  rt.cue('retry');
  void Promise.allSettled([
    invokeRefresh(handler),
    waitMinimumRefresh(rt),
  ]).then(([refreshOutcome]) => {
    if (rt.active.refreshGeneration !== generation) return;
    if (refreshOutcome?.status === 'rejected') {
      rt.toast.error(rt.refreshFailedLabel());
    }
    rt.active.state = advancePullSettle(rt.active.state);
    syncSignals(rt.signals, rt.active.state);
    scheduleSettleFinish(rt);
  });
}

function endPointerTracking(
  rt: PullRuntime,
  hostEl: HTMLElement
): PullToRefreshState {
  const { active } = rt;
  const pointerId = active.pointerId;
  const prev = active.state;
  active.pointerId = null;
  active.startTarget = null;
  runCleanup(active, 'stopDocListeners');
  if (pointerId !== null) setCaptureSafely(hostEl, pointerId, 'release');
  return prev;
}

function finishDrag(
  rt: PullRuntime,
  hostEl: HTMLElement,
  mode: 'commit' | 'cancel'
): void {
  const prev = endPointerTracking(rt, hostEl);
  if (prev.phase !== 'pulling') {
    if (prev.phase === 'pending' || prev.phase === 'rejected') {
      rt.active.state = { phase: 'idle' };
      syncSignals(rt.signals, rt.active.state);
    }
    return;
  }
  if (prev.distance > 0) {
    rt.active.stopClickSuppress?.();
    rt.active.stopClickSuppress = suppressNextClick(
      hostEl.ownerDocument,
      rt.timers
    );
  }
  if (mode === 'commit') {
    const committed = commitPull(prev, rt.options.config);
    rt.active.state = committed.next;
    syncSignals(rt.signals, committed.next);
    if (committed.trigger) {
      runRefresh(rt, rt.options.onRefresh());
      return;
    }
  } else {
    rt.active.state = cancelPull(prev);
    syncSignals(rt.signals, rt.active.state);
  }
  if (rt.active.state.phase === 'settling') scheduleSettleFinish(rt);
}

function canEngagePullDrag(rt: PullRuntime, hostEl: HTMLElement): boolean {
  const { active } = rt;
  if (isMouseOnScrollbar(hostEl, active.startClientX, active.pointerType)) {
    return false;
  }
  if (
    hasSelectableMouseTextTarget(active.startTarget, hostEl, active.pointerType)
  ) {
    return false;
  }
  return canEngageAtScrollTop(active.startTarget, hostEl);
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
    () => canEngagePullDrag(rt, hostEl)
  );
  active.state = next;
  if (next.phase === 'rejected') {
    runCleanup(active, 'stopDocListeners');
    active.pointerId = null;
    active.startTarget = null;
    active.state = { phase: 'idle' };
    syncSignals(rt.signals, active.state);
    return;
  }
  if (next.phase !== 'pulling') return;
  if (prev.phase !== 'pulling') {
    setCaptureSafely(hostEl, event.pointerId, 'capture');
  }
  if (!(prev.phase === 'pulling' && prev.armed) && next.armed) rt.cue('tick');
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
  if (isDownwardPullDelta(dx, dy, rt.options.config?.slopPx) === 'reject') {
    return false;
  }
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
    if (rt.active.pointerId === event.pointerId)
      finishDrag(rt, hostEl, 'commit');
  };
  const onCancel = (event: PointerEvent): void => {
    if (rt.active.pointerId === event.pointerId)
      finishDrag(rt, hostEl, 'cancel');
  };
  doc.addEventListener('pointermove', onMove);
  hostEl.addEventListener('touchmove', onTouchMove, { passive: false });
  doc.addEventListener('pointerup', onUp);
  doc.addEventListener('pointercancel', onCancel);
  rt.active.stopDocListeners = () => {
    doc.removeEventListener('pointermove', onMove);
    hostEl.removeEventListener('touchmove', onTouchMove);
    doc.removeEventListener('pointerup', onUp);
    doc.removeEventListener('pointercancel', onCancel);
  };
}

function canStartPull(
  rt: PullRuntime,
  hostEl: HTMLElement,
  event: PointerEvent
): boolean {
  if (
    claimedDownEvents.has(event) ||
    rt.options.onRefresh() === undefined ||
    rt.active.pointerId !== null ||
    rt.active.state.phase === 'refreshing' ||
    !event.isPrimary
  ) {
    return false;
  }
  if (event.pointerType === 'mouse' && event.button !== 0) return false;
  return !isPullIgnoredTarget(event.target, hostEl);
}

function runCleanup(
  active: ActivePull,
  key:
    | 'stopDocListeners'
    | 'stopSettleTimer'
    | 'stopMinDelayTimer'
    | 'stopClickSuppress'
): void {
  active[key]?.();
  active[key] = null;
}

function resetPull(rt: PullRuntime): void {
  rt.active.refreshGeneration += 1;
  runCleanup(rt.active, 'stopDocListeners');
  runCleanup(rt.active, 'stopSettleTimer');
  runCleanup(rt.active, 'stopMinDelayTimer');
  runCleanup(rt.active, 'stopClickSuppress');
  rt.active.pointerId = null;
  rt.active.startTarget = null;
  rt.active.state = { phase: 'idle' };
  syncSignals(rt.signals, rt.active.state);
}

function bindPullHost(rt: PullRuntime, hostEl: HTMLElement): () => void {
  const onDown = (event: PointerEvent): void => {
    if (!canStartPull(rt, hostEl, event)) return;
    claimedDownEvents.add(event);
    runCleanup(rt.active, 'stopSettleTimer');
    rt.active.pointerId = event.pointerId;
    rt.active.pointerType = event.pointerType;
    rt.active.startClientX = event.clientX;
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

function buildPullRuntime(
  options: UsePullToRefreshOptions,
  signals: PullSignals
): PullRuntime {
  const reducedMotion = useOptionalReducedMotion();
  return {
    active: {
      pointerId: null,
      pointerType: '',
      startClientX: 0,
      startTarget: null,
      state: { phase: 'idle' },
      refreshGeneration: 0,
      stopDocListeners: null,
      stopClickSuppress: null,
      stopSettleTimer: null,
      stopMinDelayTimer: null,
    },
    signals,
    options,
    timers: useOptionalTimers(),
    cue: useUiCue(),
    toast: useToast(),
    refreshFailedLabel:
      options.refreshFailedLabel ??
      (() => 'Couldn’t refresh. Pull again to retry.'),
    reducedMotion: () => reducedMotion?.() === true,
  };
}

export function usePullToRefresh(
  options: UsePullToRefreshOptions
): PullToRefreshHandle {
  const screenActive = useScreenActive();
  const [host, setHost] = createSignal<HTMLElement | undefined>();
  const [phase, setPhase] = createSignal<PullToRefreshPhase>('idle');
  const [distance, setDistance] = createSignal(0);
  const [progress, setProgress] = createSignal(0);
  const [armed, setArmed] = createSignal(false);
  const rt = buildPullRuntime(options, {
    setPhase,
    setDistance,
    setProgress,
    setArmed,
  });
  const isEnabled = (): boolean =>
    screenActive() &&
    options.enabled?.() !== false &&
    options.onRefresh() !== undefined;
  createEffect(
    () => (isEnabled() ? host() : undefined),
    (hostEl) => {
      if (hostEl !== undefined) return bindPullHost(rt, hostEl);
      resetPull(rt);
      return undefined;
    }
  );
  onCleanup(() => resetPull(rt));
  return {
    ref: setHost,
    phase,
    distance,
    progress,
    armed,
    visible: () =>
      phase() === 'pulling' ||
      phase() === 'refreshing' ||
      phase() === 'settling',
    refreshing: () => phase() === 'refreshing',
    contentStyle: () => {
      const transform = pullTransformCss(distance());
      return transform === undefined ? undefined : { transform };
    },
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
