import type { Timers } from '@platform/clock-shared/types';
import {
  launchState,
  reportLaunch,
} from '@platform/ui-recovery-client/opening';
import { PRODUCT_NAME } from '@product/product-identity-shared/identity-values';

export const STARTUP_SLOW_MS = 8_000;
export const STARTUP_AUTO_RELOAD_MS = 20_000;
export const STARTUP_CEILING_MS = 60_000;

export type StartupProgress = {
  readonly observe: (onProgress: () => void) => () => void;
};

export type StartupStallWatch = {
  readonly document: Document;
  readonly timers: Timers;
  readonly progress: StartupProgress;
  readonly reload: () => void;
  readonly autoReloadAttempted: () => boolean;
  readonly markAutoReloadAttempted: () => void;
  readonly clearAutoReloadAttempted: () => void;
};

export function watchStartupStall(watch: StartupStallWatch): void {
  const { timers } = watch;
  let slowTimer: unknown;
  let reloadTimer: unknown;
  let ceilingTimer: unknown;
  let stopObserving: () => void = () => undefined;

  const settle = (): void => {
    timers.clearTimeout(slowTimer);
    timers.clearTimeout(reloadTimer);
    timers.clearTimeout(ceilingTimer);
    stopObserving();
  };

  const stillOpening = (): boolean => {
    if (launchState(watch.document) !== 'ready') return true;
    watch.clearAutoReloadAttempted();
    settle();
    return false;
  };

  const offerRecovery = (): void => {
    if (stillOpening())
      reportLaunch({
        state: 'delayed',
        product: PRODUCT_NAME,
        document: watch.document,
        reload: watch.reload,
      });
  };

  const reloadStalledStartup = (): void => {
    if (!stillOpening()) return;
    offerRecovery();
    settle();
    if (launchState(watch.document) === 'failed') return;
    if (watch.autoReloadAttempted()) return;
    watch.markAutoReloadAttempted();
    watch.reload();
  };

  const waitForProgress = (): void => {
    timers.clearTimeout(slowTimer);
    timers.clearTimeout(reloadTimer);
    slowTimer = timers.setTimeout(offerRecovery, STARTUP_SLOW_MS);
    reloadTimer = timers.setTimeout(
      reloadStalledStartup,
      STARTUP_AUTO_RELOAD_MS
    );
  };

  waitForProgress();
  ceilingTimer = timers.setTimeout(reloadStalledStartup, STARTUP_CEILING_MS);
  stopObserving = watch.progress.observe(() => {
    if (stillOpening()) waitForProgress();
  });
}
