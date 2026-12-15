import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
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
import {
  canEngageAtScrollTop,
  capturePointerSafely,
  isMouseOnScrollbar,
  isPullIgnoredTarget,
  releasePointerSafely,
  suppressNextClick,
} from './dom-guards';

const MIN_REFRESH_MS = 800;
const SETTLE_DURATION_MS = 180;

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

function stateDistance(state: PullToRefreshState): number {
  if (state.phase === 'pulling' || state.phase === 'refreshing') {
    return state.distance;
  }
  return 0;
}

function syncSignals(signals: PullSignals, state: PullToRefreshState): void {
  signals.setPhase(state.phase);
  signals.setDistance(stateDistance(state));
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
  const work = invokeRefresh(handler);
  void Promise.allSettled([work, waitMinimumRefresh(rt)]).then(() => {
    if (rt.active.refreshGeneration !== generation) return;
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
  detachDocListeners(active);
  if (pointerId !== null) releasePointerSafely(hostEl, pointerId);
  return prev;
}

function suppressClickAfterPull(
  rt: PullRuntime,
  hostEl: HTMLElement,
  distance: number
): void {
  if (distance <= 0) return;
  rt.active.stopClickSuppress?.();
  rt.active.stopClickSuppress = suppressNextClick(
    hostEl.ownerDocument,
    rt.timers
  );
}

function commitDrag(rt: PullRuntime, hostEl: HTMLElement): void {
  const prev = endPointerTracking(rt, hostEl);
  if (prev.phase !== 'pulling') {
    if (prev.phase === 'pending' || prev.phase === 'rejected') {
      rt.active.state = { phase: 'idle' };
      syncSignals(rt.signals, rt.active.state);
    }
    return;
  }
  suppressClickAfterPull(rt, hostEl, prev.distance);
  const committed = commitPull(prev, rt.options.config);
  rt.active.state = committed.next;
  syncSignals(rt.signals, committed.next);
  if (committed.trigger) {
    runRefresh(rt, rt.options.onRefresh());
    return;
  }
  if (committed.next.phase === 'settling') scheduleSettleFinish(rt);
}

function cancelDrag(rt: PullRuntime, hostEl: HTMLElement): void {
  const prev = endPointerTracking(rt, hostEl);
  if (prev.phase !== 'pulling') {
    if (prev.phase === 'pending' || prev.phase === 'rejected') {
      rt.active.state = { phase: 'idle' };
      syncSignals(rt.signals, rt.active.state);
    }
    return;
  }
  suppressClickAfterPull(rt, hostEl, prev.distance);
  const next = cancelPull(prev);
  rt.active.state = next;
  syncSignals(rt.signals, next);
  if (next.phase === 'settling') scheduleSettleFinish(rt);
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
    if (rt.active.pointerId === event.pointerId) commitDrag(rt, hostEl);
  };
  const onCancel = (event: PointerEvent): void => {
    if (rt.active.pointerId === event.pointerId) cancelDrag(rt, hostEl);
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
  if (!event.isPrimary) return false;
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

function contentTransformStyle(
  distance: number
): JSX.CSSProperties | undefined {
  const transform = pullTransformCss(distance);
  return transform === undefined ? undefined : { transform };
}

function createPullRuntime(
  options: UsePullToRefreshOptions,
  signals: PullSignals
): PullRuntime {
  const reducedMotion = useOptionalReducedMotion();
  return {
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
    signals,
    options,
    timers: useOptionalTimers(),
    cue: useUiCue(),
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
  const rt = createPullRuntime(options, {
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
