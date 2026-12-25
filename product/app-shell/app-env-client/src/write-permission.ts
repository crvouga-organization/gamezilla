import type { Timers } from '@platform/clock-shared/types';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';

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
