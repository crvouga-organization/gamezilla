import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js';
import {
  type NavigationPresentation,
  type NavigationSwipeState,
  type PushEntrancePhase,
  useOptionalNavigationTransition,
} from '../navigation-transition';
import { underlayScrimFor, underlayTransformFor } from '../screen-underlay';
import {
  useOptionalBreakpoint,
  useOptionalReducedMotion,
} from '../theme-context/index';

const PUSH_UNDERLAY_FALLBACK_MS = 1200;
const PUSH_ENTER_MS = 320;
const POP_RETURN_MS = 280;

export type KeepAlivePhase =
  | 'idle'
  | 'pushLeaving'
  | 'pushEntering'
  | 'popLeaving'
  | 'popReturning';

export type UnderlayVisualState =
  | 'holding'
  | 'swiping'
  | 'settling'
  | 'dismissing'
  | 'pushing'
  | undefined;

type PhaseResult = {
  readonly phase: KeepAlivePhase;
  readonly ms: number;
  readonly presentation: NavigationPresentation;
};
const IDLE_PHASE: PhaseResult = { phase: 'idle', ms: 0, presentation: 'stack' };

function resolveLeavingPhase(
  direction: string,
  presentation: NavigationPresentation,
  paneId: string,
  hasUnderlay: boolean
): PhaseResult {
  if (direction === 'push' && hasUnderlay) {
    return {
      phase: 'pushLeaving',
      ms: PUSH_UNDERLAY_FALLBACK_MS,
      presentation,
    };
  }
  if (direction === 'pop' && paneId !== '__tabs__') {
    return { phase: 'popLeaving', ms: POP_RETURN_MS, presentation };
  }
  return IDLE_PHASE;
}

function resolveEnteringPhase(
  direction: string,
  presentation: NavigationPresentation,
  paneId: string
): PhaseResult {
  if (direction === 'pop') {
    return { phase: 'popReturning', ms: POP_RETURN_MS, presentation };
  }
  if (direction === 'push' && paneId !== '__tabs__') {
    return { phase: 'pushEntering', ms: PUSH_ENTER_MS, presentation };
  }
  return IDLE_PHASE;
}

function resolveKeepAlivePhase(args: {
  readonly nowActive: boolean;
  readonly wasActive: boolean;
  readonly direction: string;
  readonly presentation: NavigationPresentation;
  readonly paneId: string;
  readonly hasUnderlay: boolean;
}): PhaseResult {
  if (args.wasActive && !args.nowActive) {
    return resolveLeavingPhase(
      args.direction,
      args.presentation,
      args.paneId,
      args.hasUnderlay
    );
  }
  if (!args.wasActive && args.nowActive) {
    return resolveEnteringPhase(args.direction, args.presentation, args.paneId);
  }
  return IDLE_PHASE;
}

function shouldAnimateTransition(args: {
  readonly nowActive: boolean;
  readonly wasActive: boolean | undefined;
  readonly hasUnderlay: boolean;
  readonly hasNav: boolean;
  readonly hasPaint: boolean;
  readonly hasTimers: boolean;
  readonly reduced: boolean;
  readonly desktop: boolean;
}): boolean {
  if (args.wasActive === undefined || args.nowActive === args.wasActive) {
    return false;
  }
  return (
    args.hasUnderlay &&
    args.hasNav &&
    args.hasPaint &&
    args.hasTimers &&
    !args.reduced &&
    !args.desktop
  );
}

function computeKeepAliveNext(args: {
  readonly nowActive: boolean;
  readonly wasActive: boolean | undefined;
  readonly hasUnderlay: boolean;
  readonly paneId: string;
  readonly nav: ReturnType<typeof useOptionalNavigationTransition>;
  readonly frame: ReturnType<typeof useOptionalFramePort>;
  readonly timers: ReturnType<typeof useOptionalTimers>;
  readonly reduced: boolean;
  readonly desktop: boolean;
}): PhaseResult {
  if (
    !shouldAnimateTransition({
      nowActive: args.nowActive,
      wasActive: args.wasActive,
      hasUnderlay: args.hasUnderlay,
      hasNav: args.nav !== undefined,
      hasPaint: args.frame?.synchronizedWithPaint === true,
      hasTimers: args.timers !== undefined,
      reduced: args.reduced,
      desktop: args.desktop,
    }) ||
    args.nav === undefined
  ) {
    return IDLE_PHASE;
  }
  return resolveKeepAlivePhase({
    nowActive: args.nowActive,
    wasActive: args.wasActive === true,
    direction: untrack(args.nav.direction),
    presentation: untrack(args.nav.presentation),
    paneId: args.paneId,
    hasUnderlay: args.hasUnderlay,
  });
}

export function useKeepAliveTransitions(args: {
  readonly isActive: Accessor<boolean>;
  readonly paneId: () => string;
  readonly hasUnderlay: () => boolean;
}): {
  readonly phase: Accessor<KeepAlivePhase>;
  readonly presentation: Accessor<NavigationPresentation>;
} {
  const nav = useOptionalNavigationTransition();
  const breakpoint = useOptionalBreakpoint();
  const reduced = useOptionalReducedMotion();
  const frame = untrack(useOptionalFramePort);
  const timers = untrack(useOptionalTimers);
  const [phase, setPhase] = createSignal<KeepAlivePhase>('idle');
  const [presentation, setPresentation] =
    createSignal<NavigationPresentation>('stack');
  let stopTimer: (() => void) | undefined;
  const clearTimer = (): void => {
    stopTimer?.();
    stopTimer = undefined;
  };
  onCleanup(clearTimer);

  createSteadyEffect(args.isActive, (nowActive, wasActive) => {
    clearTimer();
    setPhase('idle');
    const next = computeKeepAliveNext({
      nowActive,
      wasActive,
      hasUnderlay: untrack(args.hasUnderlay),
      paneId: untrack(args.paneId),
      nav,
      frame,
      timers,
      reduced: untrack(() => reduced?.()) === true,
      desktop: (untrack(() => breakpoint?.()) ?? 'mobile') === 'desktop',
    });
    if (next.phase === 'idle' || timers === undefined) return;
    setPresentation(next.presentation);
    setPhase(next.phase);
    if (next.phase === 'pushEntering') nav?.notifyPushStart();
    const id = timers.setTimeout(() => {
      stopTimer = undefined;
      setPhase('idle');
      if (next.phase === 'pushEntering') nav?.notifyPushEnd();
    }, next.ms);
    stopTimer = () => timers.clearTimeout(id);
  });

  createSteadyEffect(
    () => (phase() === 'pushLeaving' ? nav?.pushPhase() : undefined),
    (pushPhase) => {
      if (pushPhase === 'idle') {
        clearTimer();
        setPhase('idle');
      }
    }
  );
  return { phase, presentation };
}

function resolveSwipeUnderlay(
  swipe: NavigationSwipeState | undefined
): UnderlayVisualState {
  if (swipe === undefined) return undefined;
  if (swipe.dismissing) return 'dismissing';
  if (swipe.settling) return 'settling';
  return swipe.active ? 'swiping' : undefined;
}

export function resolveUnderlayState(args: {
  readonly isActive: boolean;
  readonly isUnderlay: boolean;
  readonly phase: KeepAlivePhase;
  readonly pushPhase: PushEntrancePhase | undefined;
  readonly swipe: NavigationSwipeState | undefined;
  readonly deckPhase?: 'pushLeaving' | 'popReturning' | undefined;
}): UnderlayVisualState {
  if (!args.isActive && args.deckPhase === 'pushLeaving') return 'pushing';
  if (!args.isActive && args.isUnderlay) {
    const swiping = resolveSwipeUnderlay(args.swipe);
    if (swiping !== undefined) return swiping;
  }
  if (args.phase !== 'pushLeaving') return undefined;
  return args.pushPhase === 'waiting' ? 'holding' : 'pushing';
}

function inlineSign(el: HTMLElement): 1 | -1 {
  const dir =
    el.closest('[dir]')?.getAttribute('dir') ??
    el.ownerDocument.documentElement.getAttribute('dir');
  return dir === 'rtl' ? -1 : 1;
}

function paintUnderlayProgress(
  pane: HTMLElement,
  scrim: HTMLElement | undefined,
  presentation: NavigationPresentation,
  progress: number
): void {
  const sign = inlineSign(pane);
  pane.style.transform = underlayTransformFor(presentation, progress, sign);
  if (scrim !== undefined) {
    scrim.style.opacity = underlayScrimFor(presentation, progress);
  }
}

function clearUnderlayInline(
  pane: HTMLElement,
  scrim: HTMLElement | undefined
): void {
  pane.style.transform = '';
  pane.style.transitionDuration = '';
  if (scrim !== undefined) {
    scrim.style.opacity = '';
    scrim.style.transitionDuration = '';
  }
}

export function useUnderlaySwipeDriver(args: {
  readonly pane: Accessor<HTMLDivElement | undefined>;
  readonly scrim: Accessor<HTMLDivElement | undefined>;
  readonly state: Accessor<UnderlayVisualState>;
  readonly presentation: Accessor<NavigationPresentation>;
}): void {
  const nav = useOptionalNavigationTransition();
  createSteadyEffect(
    () => ({
      pane: args.pane(),
      scrim: args.scrim(),
      state: args.state(),
      presentation: args.presentation(),
    }),
    ({ pane, scrim, state, presentation }) => {
      if (pane === undefined) return undefined;
      if (state === 'swiping' && nav !== undefined) {
        pane.style.transitionDuration = '';
        if (scrim !== undefined) scrim.style.transitionDuration = '';
        paintUnderlayProgress(
          pane,
          scrim,
          presentation,
          untrack(nav.swipe).progress
        );
        return nav.onSwipeFrame((p) =>
          paintUnderlayProgress(pane, scrim, presentation, p)
        );
      }
      if (state === 'settling') {
        pane.style.transitionDuration = '';
        if (scrim !== undefined) scrim.style.transitionDuration = '';
        paintUnderlayProgress(pane, scrim, presentation, 0);
        return undefined;
      }
      if (state === 'dismissing') {
        const dur = `${untrack(() => nav?.swipe().durationMs) ?? 240}ms`;
        pane.style.transitionDuration = dur;
        pane.style.transform = 'translate3d(0, 0, 0) scale(1)';
        if (scrim !== undefined) {
          scrim.style.transitionDuration = dur;
          scrim.style.opacity = '0';
        }
        return undefined;
      }
      clearUnderlayInline(pane, scrim);
      return undefined;
    }
  );
}

export function keepAlivePaneClasses(args: {
  readonly contentSized: boolean;
  readonly backdropVisible: boolean;
  readonly underlay: UnderlayVisualState;
  readonly phase: KeepAlivePhase;
  readonly presentation: NavigationPresentation;
}) {
  const modal = args.presentation === 'modal';
  return [
    args.contentSized ? 'box' : 'box flex-1 min-h-0',
    {
      'absolute inset-0': args.backdropVisible,
      screenUnderlay: args.underlay !== undefined,
      screenPopLeave: args.phase === 'popLeaving' && !modal,
      screenModalLeave: args.phase === 'popLeaving' && modal,
      screenPopReturn: args.phase === 'popReturning' && !modal,
      screenModalReturn: args.phase === 'popReturning' && modal,
      screenPushEnter: args.phase === 'pushEntering' && !modal,
      screenModalEnter: args.phase === 'pushEntering' && modal,
    },
  ];
}

export function buildKeepAlivePaneStyle(args: {
  readonly shown: boolean;
  readonly contentSized: boolean;
}): JSX.CSSProperties {
  return {
    display: args.shown ? 'flex' : 'none',
    flex: args.contentSized ? '1 0 auto' : undefined,
    contain: args.contentSized ? 'style' : 'layout style',
  };
}
