import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { AppLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';

export const WRITE_PERMISSION_REFRESH_MS = 8 * 60 * 1000;

export function keepWritePermissionWarm(args: {
  readonly prime: () => Promise<void>;
  readonly timers: Timers;
  readonly lifecycle: AppLifecycle;
  readonly askImmediately?: boolean;
}): () => void {
  if (args.askImmediately === false) {
    return () => undefined;
  }

  let warmed = false;
  let stopped = false;

  const warmOnce = (): void => {
    if (stopped || warmed || !args.lifecycle.isForeground()) return;
    warmed = true;
    void args.prime();
  };

  if (args.lifecycle.isForeground()) {
    warmOnce();
    return () => {
      stopped = true;
    };
  }

  const unsubscribe = args.lifecycle.subscribe((event) => {
    if (event !== 'foreground') return;
    warmOnce();
    unsubscribe();
  });

  return () => {
    stopped = true;
    unsubscribe();
  };
}
