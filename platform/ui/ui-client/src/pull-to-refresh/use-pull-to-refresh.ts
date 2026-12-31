import {
  type ClockContextValue,
  useOptionalClockContext,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, onCleanup } from 'solid-js';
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
  type PullToRefreshContentAttrs,
  type PullToRefreshHostAttrs,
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
type TimersApi = ClockContextValue['timers'] | undefined;

export type UsePullToRefreshOptions = {
  readonly onRefresh: Accessor<ScreenRefreshHandler | undefined>;
  readonly enabled?: Accessor<boolean> | undefined;
  readonly config?: PullToRefreshConfig | undefined;
  readonly refreshFailedLabel?: (() => string) | undefined;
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
  readonly sync: (state: PullToRefreshState) => void;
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

function walkAncestors(
  start: Element | null,
  host: HTMLElement,
  match: (node: Element) => boolean
): boolean {
  let node = start;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (match(node)) return true;
    if (node === host) return false;
    node = node.parentElement;
  }
  return false;
}

function isPullIgnoredTarget(
  target: EventTarget | null,
  host: HTMLElement
): boolean {
  return walkAncestors(
    target instanceof Element ? target : null,
    host,
    (node) =>
      node.matches(IGNORED_SELECTOR) ||
      (node !== host && node.matches(OVERLAY_SELECTOR))
  );
}

function isMouseDragBlocked(active: ActivePull, host: HTMLElement): boolean {
  if (active.pointerType !== 'mouse') return false;
  if (host.clientWidth > 0) {
    const { left, width } = host.getBoundingClientRect();
    if (
      width > host.clientWidth &&
      active.startClientX >= left + host.clientWidth
    ) {
      return true;
    }
  }
  const view = host.ownerDocument.defaultView;
  return (
    view !== null &&
    walkAncestors(
      active.startTarget instanceof Element ? active.startTarget : null,
      host,
      (node) => view.getComputedStyle(node).userSelect === 'text'
    )
  );
}

function canEngageAtScrollTop(
  target: EventTarget | null,
  host: HTMLElement
): boolean {
  if (host.scrollTop > SCROLL_TOP_TOLERANCE_PX) return false;
  let start: Element | null = target instanceof Element ? target : null;
  if (start === null && target instanceof Node) start = target.parentElement;
  return !walkAncestors(
    start,
    host,
    (node) => node.scrollTop > SCROLL_TOP_TOLERANCE_PX
  );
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
  const clear = (): void => {
    if (!active) return;
    active = false;
    doc.removeEventListener('click', blockClick, true);
    stopTimer?.();
    stopTimer = null;
  };
  doc.addEventListener('click', blockClick, { capture: true, once: true });
  if (timers !== undefined) {
    const id = timers.setTimeout(clear, 0);
    stopTimer = () => timers.clearTimeout(id);
  } else {
    queueMicrotask(clear);
  }
  return clear;
}

function setPullState(rt: PullRuntime, state: PullToRefreshState): void {
  rt.active.state = state;
  rt.sync(state);
}

function scheduleSettleFinish(rt: PullRuntime): void {
  runCleanup(rt.active, 'stopSettleTimer');
  const finish = (): void => {
    rt.active.stopSettleTimer = null;
    setPullState(rt, advancePullSettle(rt.active.state));
  };
  const timers = rt.timers;
  if (rt.reducedMotion() || timers === undefined) {
    finish();
    return;
  }
  const id = timers.setTimeout(finish, SETTLE_DURATION_MS);
  rt.active.stopSettleTimer = () => timers.clearTimeout(id);
}

function waitMinimumRefresh(rt: PullRuntime): Promise<void> {
  const timers = rt.timers;
  if (timers === undefined) return Promise.resolve();
  return new Promise((resolve) => {
    const id = timers.setTimeout(() => {
      rt.active.stopMinDelayTimer = null;
      resolve();
    }, MIN_REFRESH_MS);
    rt.active.stopMinDelayTimer = () => {
      if (id !== undefined) timers.clearTimeout(id);
      resolve();
    };
  });
}

function invokeRefresh(
  handler: ScreenRefreshHandler | undefined
): Promise<void> {
  try {
    return Promise.resolve(handler?.());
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
    if (refreshOutcome.status === 'rejected') {
      rt.toast.error(rt.refreshFailedLabel());
    }
    setPullState(rt, advancePullSettle(rt.active.state));
    scheduleSettleFinish(rt);
  });
}

function finishDrag(
  rt: PullRuntime,
  hostEl: HTMLElement,
  mode: 'commit' | 'cancel'
): void {
  const { active } = rt;
  const pointerId = active.pointerId;
  const prev = active.state;
  active.pointerId = null;
  active.startTarget = null;
  runCleanup(active, 'stopDocListeners');
  if (pointerId !== null) setCaptureSafely(hostEl, pointerId, 'release');
  if (prev.phase !== 'pulling') {
    if (prev.phase === 'pending' || prev.phase === 'rejected') {
      setPullState(rt, { phase: 'idle' });
    }
    return;
  }
  if (prev.distance > 0) {
    active.stopClickSuppress?.();
    active.stopClickSuppress = suppressNextClick(
      hostEl.ownerDocument,
      rt.timers
    );
  }
  const committed =
    mode === 'commit'
      ? commitPull(prev, rt.options.config)
      : { next: cancelPull(prev), trigger: false };
  setPullState(rt, committed.next);
  if (committed.trigger) {
    runRefresh(rt, rt.options.onRefresh());
    return;
  }
  if (active.state.phase === 'settling') scheduleSettleFinish(rt);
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
    () =>
      !isMouseDragBlocked(active, hostEl) &&
      canEngageAtScrollTop(active.startTarget, hostEl)
  );
  if (next.phase === 'rejected') {
    runCleanup(active, 'stopDocListeners');
    active.pointerId = null;
    active.startTarget = null;
    setPullState(rt, { phase: 'idle' });
    return;
  }
  active.state = next;
  if (next.phase !== 'pulling') return;
  if (prev.phase !== 'pulling')
    setCaptureSafely(hostEl, event.pointerId, 'capture');
  if (!(prev.phase === 'pulling' && prev.armed) && next.armed) rt.cue('tick');
  rt.sync(next);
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
  const blocked =
    claimedDownEvents.has(event) ||
    rt.options.onRefresh() === undefined ||
    rt.active.pointerId !== null ||
    rt.active.state.phase === 'refreshing' ||
    !event.isPrimary ||
    (event.pointerType === 'mouse' && event.button !== 0);
  return !blocked && !isPullIgnoredTarget(event.target, hostEl);
}

const CLEANUP_KEYS = [
  'stopDocListeners',
  'stopSettleTimer',
  'stopMinDelayTimer',
  'stopClickSuppress',
] as const;

function runCleanup(
  active: ActivePull,
  key: (typeof CLEANUP_KEYS)[number]
): void {
  active[key]?.();
  active[key] = null;
}

function resetPull(rt: PullRuntime): void {
  rt.active.refreshGeneration += 1;
  for (const key of CLEANUP_KEYS) runCleanup(rt.active, key);
  rt.active.pointerId = null;
  rt.active.startTarget = null;
  setPullState(rt, { phase: 'idle' });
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
  sync: (state: PullToRefreshState) => void
): PullRuntime {
  const reducedMotion = useOptionalReducedMotion();
  const time = useOptionalClockContext();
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
    sync,
    options,
    get timers() {
      return time?.timers;
    },
    cue: useUiCue(),
    toast: useToast(),
    refreshFailedLabel:
      options.refreshFailedLabel ??
      (() => 'Couldn’t refresh. Pull again to retry.'),
    reducedMotion: () => reducedMotion?.() === true,
  };
}

function createPullSignals() {
  const [phase, setPhase] = createSignal<PullToRefreshPhase>('idle');
  const [distance, setDistance] = createSignal(0);
  const [progress, setProgress] = createSignal(0);
  const [armed, setArmed] = createSignal(false);
  const sync = (state: PullToRefreshState): void => {
    const { phase: next } = state;
    setPhase(next);
    setDistance(
      next === 'pulling' || next === 'refreshing' ? state.distance : 0
    );
    setProgress(
      next === 'pulling' ? state.progress : Number(next === 'refreshing')
    );
    setArmed(next === 'pulling' ? state.armed : next === 'refreshing');
  };
  return {
    sync,
    phase,
    distance,
    progress,
    armed,
    visible: () =>
      phase() === 'pulling' ||
      phase() === 'refreshing' ||
      phase() === 'settling',
    refreshing: () => phase() === 'refreshing',
    contentStyle: (): JSX.CSSProperties | undefined => {
      const transform = pullTransformCss(distance());
      return transform === undefined ? undefined : { transform };
    },
    contentAttrs: (): PullToRefreshContentAttrs => ({
      'data-pulling': phase() === 'pulling' ? '' : undefined,
      'data-pull-settling': phase() === 'settling' ? '' : undefined,
      'data-pull-refreshing': phase() === 'refreshing' ? '' : undefined,
    }),
    hostAttrs: (): PullToRefreshHostAttrs => ({
      'data-pull-refresh-phase': phase() === 'idle' ? undefined : phase(),
    }),
  };
}

export function usePullToRefresh(
  options: UsePullToRefreshOptions
): PullToRefreshHandle {
  const screenActive = useScreenActive();
  const [host, setHost] = createSignal<HTMLElement | undefined>();
  const { sync, ...handles } = createPullSignals();
  const rt = buildPullRuntime(options, sync);
  const isEnabled = (): boolean =>
    screenActive() &&
    options.enabled?.() !== false &&
    options.onRefresh() !== undefined;
  createSteadyEffect(
    () => (isEnabled() ? host() : undefined),
    (hostEl) => {
      if (hostEl !== undefined) return bindPullHost(rt, hostEl);
      resetPull(rt);
      return undefined;
    }
  );
  onCleanup(() => resetPull(rt));
  return { ref: setHost, ...handles };
}
