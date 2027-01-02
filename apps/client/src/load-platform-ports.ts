// @io-wall-ok build dynamic
import type { Timers } from '@platform/clock-shared/types';

export async function loadPlatformPorts() {
  if (import.meta.env.MODE !== 'mobile') return undefined;
  return (await import('./wall-capacitor')).createPlatformPorts();
}

export function revealNativeSplash(): void {
  const cap: unknown = Reflect.get(globalThis, 'Capacitor');
  if (typeof cap !== 'object' || cap === null) return;
  const plugins: unknown = Reflect.get(cap, 'Plugins');
  if (typeof plugins !== 'object' || plugins === null) return;
  const chrome: unknown = Reflect.get(plugins, 'SystemChrome');
  if (typeof chrome !== 'object' || chrome === null) return;
  const reveal: unknown = Reflect.get(chrome, 'revealApp');
  if (typeof reveal === 'function') {
    void Promise.resolve(Reflect.apply(reveal, chrome, [])).catch(
      () => undefined
    );
  }
}

export type MobileUpdateLifecycle = {
  readonly isForeground: () => boolean;
  readonly isOnline: () => boolean;
  readonly subscribe: (
    cb: (event: 'foreground' | 'background' | 'online' | 'offline') => void
  ) => () => void;
};

// Check at once, again the moment the app returns to the foreground or the
// network comes back, and every 15s while active. Overlapping checks are
// skipped so a slow network cannot stack them up. The plugin's own timer
// cannot go below 600s, so this watch is the freshness driver; it only
// downloads and stages updates (the plugin applies them on cold start or
// when the app backgrounds, never mid-game).
export function watchMobileUpdates(
  timers: Pick<Timers, 'setInterval' | 'clearInterval'>,
  lifecycle: MobileUpdateLifecycle,
  check: () => Promise<unknown>
): () => void {
  let pending = false;
  const run = () => {
    if (pending || !lifecycle.isForeground() || !lifecycle.isOnline()) return;
    pending = true;
    void check()
      .catch(() => undefined)
      .finally(() => {
        pending = false;
      });
  };
  run();
  const unsubscribe = lifecycle.subscribe((event) => {
    if (event === 'foreground' || event === 'online') run();
  });
  const interval = timers.setInterval(run, 15_000);
  return () => {
    unsubscribe();
    timers.clearInterval(interval);
  };
}
