import { foregroundInput } from '@platform/clock-client/display-refresh';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { type Accessor, onCleanup, untrack } from 'solid-js';
import type { UiCue } from './theme-context/index';
import { useUiCue } from './theme-context/index';

export {
  preloadSwipeDismiss,
  type SwipeDismissHandle,
  useSwipeDismiss,
} from './swipe-dismiss';

const ENTER_HOLD_MS = 340;

export type PresenceCues = {
  readonly open?: UiCue | undefined;
  readonly close?: UiCue | undefined;
};

export type Presence = {
  readonly mounted: Accessor<boolean>;
  readonly ending: Accessor<boolean>;
  readonly endingStyle: Accessor<'' | undefined>;
  readonly ref: (el: HTMLElement) => void;
};

function finiteAnimations(el: HTMLElement | undefined): Animation[] {
  if (el === undefined || !el.isConnected) return [];
  if (typeof el.getAnimations !== 'function') return [];
  return el.getAnimations({ subtree: true }).filter((animation) => {
    const end = animation.effect?.getComputedTiming().endTime;
    return typeof end === 'number' && Number.isFinite(end) && end > 0;
  });
}

function finishExitAnimations(
  el: HTMLElement | undefined,
  isCurrent: () => boolean,
  unmount: () => void
): void {
  if (!isCurrent()) return;
  const running = finiteAnimations(el);
  if (running.length === 0) {
    unmount();
    return;
  }
  void Promise.allSettled(running.map((a) => a.finished)).then(() => {
    if (isCurrent()) unmount();
  });
}

function useExitEffect(args: {
  readonly ending: Accessor<boolean>;
  readonly getEl: () => HTMLElement | undefined;
  readonly unmount: () => void;
}): void {
  const frame = untrack(useOptionalFramePort);
  const timers = untrack(useOptionalTimers);
  let generation = 0;
  let stopExit = (): void => undefined;
  onCleanup(() => stopExit());
  createSteadyEffect(
    () => args.ending(),
    (leaving) => {
      generation += 1;
      stopExit();
      stopExit = (): void => undefined;
      if (!leaving) return;
      const token = generation;
      const run = (): void =>
        finishExitAnimations(
          args.getEl(),
          () => token === generation,
          args.unmount
        );
      if (!frame?.synchronizedWithPaint || timers === undefined) {
        run();
        return;
      }
      stopExit = afterPaint(frame, timers, () => {
        stopExit = (): void => undefined;
        run();
      });
    }
  );
}

function usePresenceMotionHold(
  visible: Accessor<boolean>,
  ending: Accessor<boolean>
): void {
  const timers = untrack(useOptionalTimers);
  createSteadyEffect(ending, (leaving) =>
    leaving ? foregroundInput()?.hold() : undefined
  );
  createSteadyEffect(visible, (shown, before) => {
    if (!shown || before === true || timers === undefined) return undefined;
    const release = foregroundInput()?.hold();
    if (release === undefined) return undefined;
    let released = false;
    const finish = (): void => {
      if (released) return;
      released = true;
      release();
    };
    const id = timers.setTimeout(finish, ENTER_HOLD_MS);
    return () => {
      timers.clearTimeout(id);
      finish();
    };
  });
}

export function createPresence(
  visible: Accessor<boolean>,
  cues?: PresenceCues
): Presence {
  const cue = useUiCue();
  let el: HTMLElement | undefined;
  const [mounted, setMounted] = createSteadySignal<boolean, boolean>(
    visible,
    (shown, before) => shown || before === true
  );
  const ending = (): boolean => mounted() && !visible();
  usePresenceMotionHold(visible, ending);
  useExitEffect({
    ending,
    getEl: () => el,
    unmount: () => setMounted(false),
  });
  createSteadyEffect(
    () => {
      const shown = visible();
      return { shown, sound: shown ? cues?.open : cues?.close };
    },
    ({ shown, sound }, previous) => {
      if (shown === (previous?.shown ?? false) || sound === undefined) return;
      untrack(() => cue(sound));
    }
  );
  return {
    mounted,
    ending,
    endingStyle: () => (ending() ? '' : undefined),
    ref: (node) => {
      el = node;
    },
  };
}
