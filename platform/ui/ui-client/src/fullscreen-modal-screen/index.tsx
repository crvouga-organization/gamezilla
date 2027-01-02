import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, untrack } from 'solid-js';
import {
  type NavigationDirection,
  type NavigationTransitionController,
  useOptionalNavigationTransition,
} from '../navigation-transition';
import { useSwipeDismiss } from '../presence';
import { useScreenActive } from '../screen-focus/index';
import { useUiCue } from '../theme-context/index';
import { useLayoutMode } from '../use-layout-mode';

const MODAL_ENTER_FALLBACK_MS = 380;

export type FullscreenModalScreenProps = {
  readonly class?: string | undefined;
  readonly dismissEnabled?: boolean | undefined;
  readonly dragHandleSelector?: string | undefined;
  readonly allowScrollTopDismiss?: boolean | undefined;
  readonly onDismiss?: (() => void) | undefined;
  readonly onPointerUp?:
    | JSX.EventHandlerUnion<HTMLDivElement, PointerEvent>
    | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
  readonly extraAttrs?: Record<string, string | undefined> | undefined;
  readonly children: JSX.Element;
};

export function resolveModalScreenArrivalClass(
  mode: 'compact' | 'wide',
  direction: NavigationDirection | undefined
): string | undefined {
  if (mode === 'wide') {
    return direction === 'push' ||
      direction === 'pop' ||
      direction === 'replace'
      ? 'screenWideEnter'
      : undefined;
  }
  if (direction === 'push') return 'screenModalEnter';
  if (direction === 'pop') return 'screenPopEnter';
  return undefined;
}

function useModalArrival(args: {
  readonly initial: string | undefined;
  readonly active: () => boolean;
  readonly root: () => HTMLDivElement | undefined;
  readonly nav: NavigationTransitionController | undefined;
}): () => string | undefined {
  const timers = useOptionalTimers();
  const [arrival, setArrival] = createSignal(args.initial);
  createSteadyEffect(args.active, (isActive) => {
    if (!isActive) setArrival(undefined);
  });
  createSteadyEffect(
    () => (arrival() === 'screenModalEnter' ? args.root() : undefined),
    (el) => {
      if (el === undefined) return undefined;
      args.nav?.notifyPushStart();
      if (timers === undefined) return undefined;
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        setArrival(undefined);
        args.nav?.notifyPushEnd();
      };
      const onEnd = (ev: AnimationEvent): void => {
        if (ev.target === el) finish();
      };
      el.addEventListener('animationend', onEnd);
      const id = timers.setTimeout(finish, MODAL_ENTER_FALLBACK_MS);
      return () => {
        el.removeEventListener('animationend', onEnd);
        timers.clearTimeout(id);
        if (!done) args.nav?.notifyPushEnd();
      };
    }
  );
  return arrival;
}

function canStartModalDrag(args: {
  readonly target: EventTarget | null;
  readonly dragHandleSelector: string | undefined;
  readonly allowScrollTopDismiss: boolean;
}): boolean {
  if (args.allowScrollTopDismiss) return true;
  if (args.dragHandleSelector === undefined) return false;
  const el =
    args.target instanceof Element
      ? args.target
      : args.target instanceof Node
        ? args.target.parentElement
        : null;
  return el?.closest(args.dragHandleSelector) !== null;
}

function useModalSwipeDismiss(args: {
  readonly props: FullscreenModalScreenProps;
  readonly mode: () => 'compact' | 'wide';
  readonly screenActive: () => boolean;
  readonly nav: NavigationTransitionController | undefined;
}) {
  const cue = useUiCue();
  const swipe = useSwipeDismiss({
    directions: () => ['down'],
    enabled: () =>
      args.mode() !== 'wide' &&
      args.props.dismissEnabled !== false &&
      args.props.onDismiss !== undefined &&
      args.screenActive(),
    startGuard: (target) =>
      canStartModalDrag({
        target,
        dragHandleSelector: args.props.dragHandleSelector,
        allowScrollTopDismiss: args.props.allowScrollTopDismiss === true,
      }),
    completeBeforeDismiss: true,
    onThresholdChange: (crossed) => {
      if (crossed) cue('pick');
    },
    onFrame: (progress) => args.nav?.publishSwipeFrame(progress),
    onProgress: (progress, settling, meta) => {
      const dismissing = meta?.dismissing === true;
      args.nav?.setSwipe({
        active: !settling && !dismissing && progress > 0,
        progress,
        settling: settling && !dismissing,
        dismissing,
        durationMs: meta?.durationMs,
        presentation: 'modal',
      });
    },
    onDismiss: () => {
      args.nav?.skipNextTransition();
      cue('back');
      args.props.onDismiss?.();
    },
  });
  onCleanup(() => args.nav?.clearSwipe());
  return swipe;
}

/**
 * Product-agnostic fullscreen modal screen container.
 *
 * Presents vertically from the bottom on compact viewports while the
 * underlying screen smoothly recedes and dims, and supports interactive
 * downward drag dismissal from a drag handle or top-of-scroll body.
 */
export function FullscreenModalScreen(
  props: FullscreenModalScreenProps
): JSX.Element {
  const mode = useLayoutMode();
  const nav = useOptionalNavigationTransition();
  const screenActive = useScreenActive();
  const [rootEl, setRootEl] = createSignal<HTMLDivElement>();
  const arrivalClass = useModalArrival({
    initial: untrack(() =>
      resolveModalScreenArrivalClass(mode(), nav?.direction())
    ),
    active: screenActive,
    root: rootEl,
    nav,
  });
  const swipe = useModalSwipeDismiss({ props, mode, screenActive, nav });
  const swipeActive = (): boolean =>
    swipe.swiping() || swipe.settling() || swipe.dismissing();
  return (
    <div
      ref={(el) => {
        setRootEl(el);
        swipe.ref(el);
      }}
      class={[props.class, arrivalClass()]}
      style={swipe.style()}
      data-swipe-modal={swipeActive() ? '' : undefined}
      {...swipe.attrs()}
      {...props.extraAttrs}
      onPointerUp={props.onPointerUp}
      {...(props.dataSet ? dataAttrs(props.dataSet) : {})}
    >
      {props.children}
    </div>
  );
}
