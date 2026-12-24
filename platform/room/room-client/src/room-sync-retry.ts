import type { Timers } from '@platform/clock-shared/types';

const SYNC_RETRY_MS = 5_000;

export type SyncRetry = {
  readonly arm: () => void;
  readonly noteProgress: () => void;
  readonly cancel: () => void;
};

export function createSyncRetry(args: {
  readonly timers: Timers;
  readonly isPending: () => boolean;
  readonly sendSync: () => void;
  readonly reconnect: (() => void) | undefined;
}): SyncRetry {
  let timer: unknown | null = null;
  let retries = 0;

  const clearTimer = (): void => {
    if (timer === null) return;
    args.timers.clearTimeout(timer);
    timer = null;
  };

  const cancel = (): void => {
    clearTimer();
    retries = 0;
  };

  const noteProgress = (): void => {
    retries = 0;
  };

  const arm = (): void => {
    clearTimer();
    if (!args.isPending()) return;
    timer = args.timers.setTimeout(() => {
      timer = null;
      if (!args.isPending()) {
        retries = 0;
        return;
      }
      if (retries === 0 || args.reconnect === undefined) {
        retries += 1;
        args.sendSync();
        return;
      }
      retries = 0;
      args.reconnect();
    }, SYNC_RETRY_MS);
  };

  return { arm, noteProgress, cancel };
}
