import { deferredModule } from '@platform/async-shared/deferred';
import { whenIdle } from './idle-warm';
import type { ScreenGhostController } from './screen-ghost';

const SCREEN_GHOST = deferredModule(() => import('./screen-ghost'));

export function createDeferredScreenGhostController(): ScreenGhostController {
  let real: ScreenGhostController | undefined;
  let host: HTMLElement | undefined;
  let releaseHost: (() => void) | undefined;
  let warming = false;

  const adopt = (created: ScreenGhostController): ScreenGhostController => {
    real = created;
    if (host !== undefined) releaseHost = created.registerHost(host);
    return created;
  };
  const ready = (): ScreenGhostController | undefined => {
    if (real !== undefined) return real;
    const loaded = SCREEN_GHOST.peek();
    return loaded === undefined
      ? undefined
      : adopt(loaded.createScreenGhostController());
  };
  const warm = (): void => {
    if (warming || real !== undefined) return;
    warming = true;
    whenIdle(() => {
      SCREEN_GHOST.load().then(
        () => void ready(),
        () => {
          warming = false;
        }
      );
    });
  };

  return {
    registerHost: (el) => {
      releaseHost?.();
      releaseHost = undefined;
      host = el;
      if (real !== undefined) {
        if (el !== undefined) releaseHost = real.registerHost(el);
      } else if (ready() === undefined) warm();
      return () => {
        if (host !== el) return;
        releaseHost?.();
        releaseHost = undefined;
        host = undefined;
      };
    },
    captureLeave: (direction, fromPath, presentation) =>
      ready()?.captureLeave(direction, fromPath, presentation) ?? false,
    startPush: () => ready()?.startPush(),
    finishPush: () => ready()?.finishPush(),
    syncSwipe: (swipe, underlayPath) => ready()?.syncSwipe(swipe, underlayPath),
    paintSwipeFrame: (progress) => ready()?.paintSwipeFrame(progress),
    clearStack: () => ready()?.clearStack(),
  };
}
