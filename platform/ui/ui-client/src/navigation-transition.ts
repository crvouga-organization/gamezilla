// @io-wall-ok timers

import { foregroundInput } from '@platform/clock-client/display-refresh';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { normalizePath } from '@platform/ui-shared/href';
import {
  type Accessor,
  createContext,
  createSignal,
  type Setter,
  untrack,
  useContext,
} from 'solid-js';
import type { GhostPresentation, ScreenGhostController } from './screen-ghost';
import { createDeferredScreenGhostController } from './screen-ghost-deferred';

export type NavigationDirection =
  | 'initial'
  | 'push'
  | 'pop'
  | 'replace'
  | 'tab';

export type NavigationPresentation = GhostPresentation;

export type PushEntrancePhase = 'idle' | 'waiting' | 'entering';

export type NavigationSwipeState = {
  readonly active: boolean;
  readonly progress: number;
  readonly settling: boolean;
  readonly dismissing: boolean;
  readonly durationMs?: number | undefined;
  readonly presentation?: NavigationPresentation | undefined;
};

const IDLE_NAVIGATION_SWIPE: NavigationSwipeState = {
  active: false,
  progress: 0,
  settling: false,
  dismissing: false,
};

type SwipeFrameListener = (progress: number) => void;

export type NavigationTransitionController = {
  readonly direction: Accessor<NavigationDirection>;
  readonly presentation: Accessor<NavigationPresentation>;
  readonly previousPath: Accessor<string | undefined>;
  readonly transitionSeq: Accessor<number>;
  readonly pushPhase: Accessor<PushEntrancePhase>;
  readonly swipe: Accessor<NavigationSwipeState>;
  readonly setSwipe: (next: NavigationSwipeState) => void;
  readonly publishSwipeFrame: (progress: number) => void;
  readonly onSwipeFrame: (listener: SwipeFrameListener) => () => void;
  readonly clearSwipe: () => void;
  readonly notifyPushStart: () => void;
  readonly notifyPushEnd: () => void;
  readonly skipNextTransition: () => void;
  readonly registerTabPaths: (paths: readonly string[]) => () => void;
  readonly registerModalPrefixes: (prefixes: readonly string[]) => () => void;
  readonly registerContentHost: (el: HTMLElement | undefined) => () => void;
  readonly isTabPath: (pathname: string) => boolean;
  readonly isModalPath: (pathname: string) => boolean;
};

export type NavigationTransitionRuntime = {
  readonly controller: NavigationTransitionController;
  readonly recordPush: (fromPath: string, toPath: string) => void;
  readonly recordReplace: (fromPath: string, toPath: string) => void;
  readonly recordPop: (fromPath: string, steps?: number) => void;
  readonly prepareLeave: (fromPath: string, toTarget: string | number) => void;
  readonly syncPathname: (pathname: string) => void;
};

const NavigationTransitionContext =
  createContext<NavigationTransitionController | null>(null);

export const NavigationTransitionProvider = NavigationTransitionContext;

export function useOptionalNavigationTransition():
  | NavigationTransitionController
  | undefined {
  return useContext(NavigationTransitionContext) ?? undefined;
}

export function useRegisterTabPaths(paths: Accessor<readonly string[]>): void {
  const nav = useOptionalNavigationTransition();
  if (nav === undefined) return;
  createSteadyEffect(paths, (current) => nav.registerTabPaths(current));
}

export function useRegisterModalPrefixes(
  prefixes: Accessor<readonly string[]>
): void {
  const nav = useOptionalNavigationTransition();
  if (nav === undefined) return;
  createSteadyEffect(prefixes, (current) =>
    nav.registerModalPrefixes(current)
  );
}

const MAX_ROUTE_STACK = 48;
const TRANSITION_HOLD_MS = 380;

type StackState = {
  readonly stack: string[];
  readonly tabPathSets: Set<ReadonlySet<string>>;
  readonly modalPrefixSets: Set<readonly string[]>;
  readonly frameListeners: Set<SwipeFrameListener>;
  readonly ghost: ScreenGhostController;
  pendingDirection: NavigationDirection | undefined;
  pendingSkip: boolean;
  releaseMotionHold: (() => void) | null;
  motionHoldTimer: ReturnType<typeof setTimeout> | null;
  readonly direction: Accessor<NavigationDirection>;
  readonly presentation: Accessor<NavigationPresentation>;
  readonly previousPath: Accessor<string | undefined>;
  readonly setDirection: Setter<NavigationDirection>;
  readonly setPresentation: Setter<NavigationPresentation>;
  readonly setPreviousPath: Setter<string | undefined>;
  readonly setTransitionSeq: Setter<number>;
  readonly setPushPhase: Setter<PushEntrancePhase>;
  readonly setSwipe: Setter<NavigationSwipeState>;
};

function releaseMotionHold(state: StackState): void {
  if (state.motionHoldTimer !== null) {
    globalThis.clearTimeout(state.motionHoldTimer);
    state.motionHoldTimer = null;
  }
  state.releaseMotionHold?.();
  state.releaseMotionHold = null;
}

function holdForegroundDuringTransition(state: StackState): void {
  releaseMotionHold(state);
  const release = foregroundInput()?.hold();
  if (release === undefined) return;
  state.releaseMotionHold = release;
  state.motionHoldTimer = globalThis.setTimeout(
    () => releaseMotionHold(state),
    TRANSITION_HOLD_MS
  );
}

function trimStack(stack: string[]): void {
  if (stack.length > MAX_ROUTE_STACK) {
    stack.splice(0, stack.length - MAX_ROUTE_STACK);
  }
}

function stripTargetPath(target: string): string {
  return normalizePath(target.split(/[?#]/, 1)[0] ?? target);
}

function isRegisteredTab(state: StackState, pathname: string): boolean {
  const normalized = normalizePath(pathname);
  for (const set of state.tabPathSets) {
    if (set.has(normalized)) return true;
  }
  return false;
}

function isRegisteredModal(state: StackState, pathname: string): boolean {
  const normalized = normalizePath(pathname);
  for (const list of state.modalPrefixSets) {
    for (const prefix of list) {
      if (
        normalized === prefix ||
        normalized.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
      ) {
        return true;
      }
    }
  }
  return false;
}

function resolvePresentation(
  state: StackState,
  direction: NavigationDirection,
  fromPath: string,
  toPath: string | undefined
): NavigationPresentation {
  if (direction === 'push' && toPath !== undefined) {
    return isRegisteredModal(state, toPath) &&
      !isRegisteredModal(state, fromPath)
      ? 'modal'
      : 'stack';
  }
  if (direction === 'pop') {
    const destIsModal =
      toPath !== undefined && isRegisteredModal(state, toPath);
    return isRegisteredModal(state, fromPath) && !destIsModal
      ? 'modal'
      : 'stack';
  }
  return 'stack';
}

function commitTransition(
  state: StackState,
  nextDirection: NavigationDirection,
  underPath: string | undefined,
  presentation: NavigationPresentation
): NavigationDirection {
  const resolved = state.pendingSkip ? 'initial' : nextDirection;
  state.pendingSkip = false;
  state.setDirection(resolved);
  state.setPresentation(resolved === 'initial' ? 'stack' : presentation);
  state.setPreviousPath(underPath);
  state.setPushPhase(resolved === 'push' ? 'waiting' : 'idle');
  state.setTransitionSeq((seq) => seq + 1);
  if (resolved === 'tab') {
    state.ghost.clearStack();
    releaseMotionHold(state);
  } else if (resolved === 'push' || resolved === 'pop') {
    holdForegroundDuringTransition(state);
  }
  return resolved;
}

function applyRecordPush(
  state: StackState,
  fromPath: string,
  toPath: string
): NavigationDirection {
  const from = normalizePath(fromPath);
  const to = normalizePath(toPath);
  if (from === to) return untrack(state.direction);
  if (isRegisteredTab(state, to)) {
    const dir: NavigationDirection = isRegisteredTab(state, from)
      ? 'tab'
      : 'pop';
    const pres = resolvePresentation(state, dir, from, to);
    state.pendingDirection = dir;
    state.stack.length = 0;
    state.stack.push(to);
    return commitTransition(state, dir, undefined, pres);
  }
  const priorIndex = state.stack.lastIndexOf(to);
  if (priorIndex >= 0 && priorIndex < state.stack.length - 1) {
    state.stack.splice(priorIndex + 1);
    state.pendingDirection = 'pop';
    return commitTransition(
      state,
      'pop',
      state.stack.length > 1 ? state.stack.at(-2) : undefined,
      resolvePresentation(state, 'pop', from, to)
    );
  }
  if (state.stack.at(-1) !== from) {
    state.stack.length = 0;
    state.stack.push(from);
  }
  state.stack.push(to);
  trimStack(state.stack);
  state.pendingDirection = 'push';
  return commitTransition(
    state,
    'push',
    from,
    resolvePresentation(state, 'push', from, to)
  );
}

function applyRecordReplace(
  state: StackState,
  fromPath: string,
  toPath: string
): void {
  const from = normalizePath(fromPath);
  const to = normalizePath(toPath);
  if (from === to) return;
  if (isRegisteredTab(state, to)) {
    state.stack.length = 0;
    state.stack.push(to);
    const dir: NavigationDirection = isRegisteredTab(state, from)
      ? 'tab'
      : 'pop';
    state.pendingDirection = dir;
    commitTransition(
      state,
      dir,
      undefined,
      resolvePresentation(state, dir, from, to)
    );
    return;
  }
  if (state.stack.length > 0) state.stack[state.stack.length - 1] = to;
  else state.stack.push(to);
  state.pendingDirection = 'replace';
  commitTransition(state, 'replace', state.stack.at(-2), 'stack');
}

function applyRecordPop(
  state: StackState,
  fromPath: string,
  steps = 1
): NavigationDirection {
  const count = Math.max(1, Math.abs(steps));
  for (let i = 0; i < count && state.stack.length > 1; i += 1) {
    state.stack.pop();
  }
  state.pendingDirection = 'pop';
  const target = state.stack.at(-1);
  const under = state.stack.length > 1 ? state.stack.at(-2) : undefined;
  const from = normalizePath(fromPath);
  return commitTransition(
    state,
    'pop',
    under ?? (isRegisteredTab(state, from) ? undefined : state.stack[0]),
    resolvePresentation(state, 'pop', from, target)
  );
}

function applyPrepareLeave(
  state: StackState,
  fromPath: string,
  toTarget: string | number
): void {
  const from = normalizePath(fromPath);
  let resolved: NavigationDirection;
  if (state.pendingDirection !== undefined) {
    resolved = untrack(state.direction);
  } else if (typeof toTarget === 'number') {
    resolved =
      toTarget < 0
        ? applyRecordPop(state, from, Math.abs(toTarget))
        : untrack(state.direction);
  } else {
    const to = stripTargetPath(toTarget);
    if (to === from) return;
    resolved = applyRecordPush(state, from, to);
  }
  if (resolved === 'push' || resolved === 'pop') {
    state.ghost.captureLeave(resolved, from, untrack(state.presentation));
  }
}

function reconcilePendingPath(state: StackState, current: string): void {
  state.pendingDirection = undefined;
  state.setSwipe(IDLE_NAVIGATION_SWIPE);
  state.ghost.syncSwipe(IDLE_NAVIGATION_SWIPE, undefined);
  if (state.stack.at(-1) !== current) {
    if (isRegisteredTab(state, current)) {
      state.stack.length = 0;
      state.stack.push(current);
    } else {
      state.stack[Math.max(0, state.stack.length - 1)] = current;
    }
  }
  state.setPreviousPath(
    state.stack.length > 1 ? state.stack.at(-2) : undefined
  );
}

function syncStackPop(
  state: StackState,
  current: string,
  last: string | undefined
): boolean {
  const priorIndex = state.stack.lastIndexOf(current);
  if (priorIndex < 0 || priorIndex >= state.stack.length - 1) return false;
  state.stack.splice(priorIndex + 1);
  commitTransition(
    state,
    'pop',
    state.stack.length > 1 ? state.stack.at(-2) : undefined,
    resolvePresentation(state, 'pop', last ?? current, current)
  );
  return true;
}

function syncTabSwitch(
  state: StackState,
  current: string,
  last: string | undefined
): boolean {
  if (!isRegisteredTab(state, current)) return false;
  const fromTab = last !== undefined && isRegisteredTab(state, last);
  state.stack.length = 0;
  state.stack.push(current);
  const dir: NavigationDirection = fromTab ? 'tab' : 'pop';
  const pres = fromTab
    ? 'stack'
    : resolvePresentation(state, 'pop', last ?? current, current);
  commitTransition(state, dir, undefined, pres);
  return true;
}

function applySyncPathname(state: StackState, pathname: string): void {
  const current = normalizePath(pathname);
  if (state.pendingDirection !== undefined) {
    reconcilePendingPath(state, current);
    return;
  }
  const last = state.stack.at(-1);
  if (last === current) return;
  state.setSwipe(IDLE_NAVIGATION_SWIPE);
  state.ghost.syncSwipe(IDLE_NAVIGATION_SWIPE, undefined);
  if (syncStackPop(state, current, last)) return;
  if (syncTabSwitch(state, current, last)) return;
  state.stack.push(current);
  trimStack(state.stack);
  commitTransition(
    state,
    'push',
    last,
    resolvePresentation(state, 'push', last ?? '/', current)
  );
}

function registerPathGroup<T>(target: Set<T>, entry: T): () => void {
  target.add(entry);
  return () => {
    target.delete(entry);
  };
}

function createController(
  state: StackState,
  pushPhase: Accessor<PushEntrancePhase>,
  swipe: Accessor<NavigationSwipeState>,
  transitionSeq: Accessor<number>
): NavigationTransitionController {
  return {
    direction: state.direction,
    presentation: state.presentation,
    previousPath: state.previousPath,
    transitionSeq,
    pushPhase,
    swipe,
    setSwipe: (next) => {
      state.setSwipe(next);
      state.ghost.syncSwipe(next, untrack(state.previousPath));
    },
    publishSwipeFrame: (progress) => {
      for (const listener of state.frameListeners) listener(progress);
      state.ghost.paintSwipeFrame(progress);
    },
    onSwipeFrame: (listener) =>
      registerPathGroup(state.frameListeners, listener),
    clearSwipe: () => {
      state.setSwipe(IDLE_NAVIGATION_SWIPE);
      state.ghost.syncSwipe(IDLE_NAVIGATION_SWIPE, undefined);
    },
    notifyPushStart: () => {
      if (untrack(pushPhase) === 'entering') return;
      state.setPushPhase('entering');
      state.ghost.startPush();
    },
    notifyPushEnd: () => {
      state.setPushPhase('idle');
      if (untrack(state.direction) === 'push') state.setDirection('initial');
      state.ghost.finishPush();
      releaseMotionHold(state);
    },
    skipNextTransition: () => {
      state.pendingSkip = true;
    },
    registerTabPaths: (paths) =>
      registerPathGroup(
        state.tabPathSets,
        new Set(paths.map((entry) => normalizePath(entry)))
      ),
    registerModalPrefixes: (prefixes) =>
      registerPathGroup(
        state.modalPrefixSets,
        prefixes.map((entry) => normalizePath(entry))
      ),
    registerContentHost: (el) => state.ghost.registerHost(el),
    isTabPath: (pathname) => isRegisteredTab(state, pathname),
    isModalPath: (pathname) => isRegisteredModal(state, pathname),
  };
}

export function createNavigationTransitionRuntime(
  initialPathname: string
): NavigationTransitionRuntime {
  const [direction, setDirection] =
    createSignal<NavigationDirection>('initial');
  const [presentation, setPresentation] =
    createSignal<NavigationPresentation>('stack');
  const [previousPath, setPreviousPath] = createSignal<string | undefined>(
    undefined
  );
  const [transitionSeq, setTransitionSeq] = createSignal(0);
  const [pushPhase, setPushPhase] = createSignal<PushEntrancePhase>('idle');
  const [swipe, setSwipeSignal] = createSignal<NavigationSwipeState>(
    IDLE_NAVIGATION_SWIPE
  );
  const state: StackState = {
    stack: [normalizePath(initialPathname)],
    tabPathSets: new Set(),
    modalPrefixSets: new Set(),
    frameListeners: new Set(),
    ghost: createDeferredScreenGhostController(),
    pendingDirection: undefined,
    pendingSkip: false,
    releaseMotionHold: null,
    motionHoldTimer: null,
    direction,
    presentation,
    previousPath,
    setDirection,
    setPresentation,
    setPreviousPath,
    setTransitionSeq,
    setPushPhase,
    setSwipe: setSwipeSignal,
  };
  return {
    controller: createController(state, pushPhase, swipe, transitionSeq),
    recordPush: (from, to) => {
      applyRecordPush(state, from, to);
    },
    recordReplace: (from, to) => applyRecordReplace(state, from, to),
    recordPop: (from, steps) => {
      applyRecordPop(state, from, steps);
    },
    prepareLeave: (from, to) => applyPrepareLeave(state, from, to),
    syncPathname: (pathname) => applySyncPathname(state, pathname),
  };
}
