import { useClock } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createScreenExperience } from '@product/app-env-client/browser-boundaries';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { BeforeLeaveEventArgs } from '@solidjs/router';
import { useBeforeLeave, useIsRouting, useLocation } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';
import {
  assertRouteTransitionBudget,
  monotonicPerfNow,
} from './perf-assertions';

type Frames = {
  readonly request: (run: () => void) => number;
  readonly cancel: (handle: number) => void;
};

function useScreenExperience(
  frames: Frames,
  lifecycle: AppLifecycle,
  measureNow: () => number
): void {
  const isVisible = (): boolean => lifecycle.isForeground();
  const location = useLocation();
  const routing = useIsRouting();
  const screens = createScreenExperience(useClock().now);
  let frame: number | null = null;
  let leaveWallMs: number | null = null;
  const stopFrame = (): void => {
    if (frame === null) return;
    frames.cancel(frame);
    frame = null;
  };
  useBeforeLeave((event: BeforeLeaveEventArgs) => {
    if (event.defaultPrevented || !isVisible()) return;
    stopFrame();
    leaveWallMs = measureNow();
    screens.leaving();
  });
  const unsubscribe = lifecycle.subscribe((event) => {
    if (event === 'background') {
      stopFrame();
      leaveWallMs = null;
      screens.hidden();
    }
  });
  onCleanup(unsubscribe);
  createSteadyEffect(
    () => ({ path: location.pathname, settled: !routing() }),
    ({ path, settled }) => {
      stopFrame();
      if (!settled) return;
      frame = frames.request(() => {
        frame = null;
        if (!isVisible()) {
          screens.hidden();
          leaveWallMs = null;
          return;
        }
        if (leaveWallMs !== null) {
          const elapsedMs = measureNow() - leaveWallMs;
          leaveWallMs = null;
          assertRouteTransitionBudget(elapsedMs, path, isVisible);
        }
        screens.shown(path);
      });
    }
  );
  onCleanup(stopFrame);
}

export function ScreenExperience(): JSX.Element {
  const env = useOptionalClientEnv();
  if (env !== undefined) {
    useScreenExperience(env.frame, env.lifecycle, monotonicPerfNow);
  }
  return null;
}
