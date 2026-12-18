import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { AppLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';

export const WRITE_PERMISSION_REFRESH_MS = 8 * 60 * 1000;

export function keepWritePermissionWarm(args: {
  readonly prime: () => Promise<void>;
  readonly timers: Timers;
  readonly lifecycle: AppLifecycle;
}): () => void {
  let timer: unknown;
  let stopped = false;

  const ask = (): void => {
    if (stopped || !args.lifecycle.isForeground()) return;
    void args.prime();
  };

  const arm = (): void => {
    if (stopped || timer !== undefined || !args.lifecycle.isForeground()) {
      return;
    }
    ask();
    timer = args.timers.setInterval(ask, WRITE_PERMISSION_REFRESH_MS);
  };

  const disarm = (): void => {
    if (timer === undefined) return;
    args.timers.clearInterval(timer);
    timer = undefined;
  };

  arm();
  const unsubscribe = args.lifecycle.subscribe((event) => {
    if (event === 'background') {
      disarm();
      return;
    }
    if (event === 'foreground') arm();
  });

  return () => {
    stopped = true;
    disarm();
    unsubscribe();
  };
}
