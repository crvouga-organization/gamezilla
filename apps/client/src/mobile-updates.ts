import type { Timers } from '@platform/clock-shared/types';

// Native launch/resume checks handle first open. While playing, let the
// existing updater stage new releases without forcing a reload.
export function watchMobileUpdates(
  timers: Pick<Timers, 'setInterval' | 'clearInterval'>,
  active: () => boolean,
  check: () => Promise<unknown>
): () => void {
  const interval = timers.setInterval(() => {
    if (active()) void check().catch(() => undefined);
  }, 60_000);
  return () => timers.clearInterval(interval);
}
