import type { Timers } from '@platform/clock-shared/types';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';

export const WRITE_PERMISSION_REFRESH_MS = 8 * 60 * 1000;

export function keepWritePermissionWarm(args: {
  readonly prime: () => Promise<void>;
  readonly timers: Timers;
  readonly lifecycle: AppLifecycle;
  readonly askImmediately?: boolean;
}): () => void {
  let warming = false;
  let stopped = false;

  const warmOnce = (): void => {
    if (stopped || warming || !args.lifecycle.isForeground()) return;
    warming = true;
    void args.prime().finally(() => {
      warming = false;
    });
  };

  if (args.lifecycle.isForeground()) warmOnce();

  const unsubscribe = args.lifecycle.subscribe((event) => {
    if (event !== 'foreground') return;
    warmOnce();
  });

  return () => {
    stopped = true;
    unsubscribe();
  };
}
