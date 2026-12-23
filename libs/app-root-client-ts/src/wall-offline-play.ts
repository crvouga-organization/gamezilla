// @io-wall-ok platform build
import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { NetworkStatePort } from '@pkgs/device-shared-ts/network-state';
import { createRoot, createSignal, onCleanup } from 'solid-js';

import type { OfflineNetworkController } from './offline-network-controller';
import { createOfflineNetworkState } from './offline-network-state';

const OFFLINE_PLAY_REGISTER_IDLE_MS = 2_000;

type Availability = 'preparing' | 'ready' | 'unavailable';
const [availability, setAvailability] = createRoot(() =>
  createSignal<Availability | undefined>(undefined, { ownedWrite: true })
);

export { availability as offlinePlayStatus };

async function installGames(workers: ServiceWorkerContainer): Promise<void> {
  const current = () =>
    workers.controller?.scriptURL.endsWith('/offline-play.js');
  if (!current()) setAvailability('preparing');
  try {
    const registration = await workers.register('/offline-play.js', {
      updateViaCache: 'none',
    });
    const installing = registration.installing;
    if (installing) {
      installing.addEventListener('statechange', () => {
        if (installing.state === 'redundant' && !current())
          setAvailability('unavailable');
      });
    } else if (registration.active) setAvailability('ready');
  } catch {
    if (!current()) setAvailability('unavailable');
  }
}

function scheduleStartAfterReveal(args: {
  readonly opening: { afterReveal: (callback: () => void) => void } | null;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly isDisposed: () => boolean;
  readonly start: () => void;
}): () => void {
  let idleTimer: unknown;
  let armed = false;
  args.opening?.afterReveal(() => {
    if (args.isDisposed()) return;
    armed = true;
    idleTimer = args.timers.setTimeout(() => {
      armed = false;
      args.start();
    }, OFFLINE_PLAY_REGISTER_IDLE_MS);
  });
  return () => {
    if (armed) args.timers.clearTimeout(idleTimer);
    armed = false;
  };
}

export function prepareOfflinePlay(
  opening: { afterReveal: (callback: () => void) => void } | null,
  preference: OfflineNetworkController,
  physical: NetworkStatePort,
  timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>
): void {
  if (!import.meta.env.PROD || import.meta.env.MODE === 'mobile') return;
  if (!('serviceWorker' in navigator)) {
    setAvailability('unavailable');
    return;
  }
  const workers = navigator.serviceWorker;
  const connected = !preference.isOffline() && navigator.onLine;
  setAvailability(
    workers.controller?.scriptURL.endsWith('/offline-play.js')
      ? 'ready'
      : connected
        ? 'preparing'
        : 'unavailable'
  );
  const report = () =>
    setAvailability(
      workers.controller?.scriptURL.endsWith('/offline-play.js')
        ? 'ready'
        : 'unavailable'
    );
  let disposed = false;
  let unsubscribe: (() => void) | undefined;
  const start = (): void => {
    if (disposed) return;
    void preference.ready().then(() => {
      if (disposed) return;
      workers.addEventListener('controllerchange', report);
      unsubscribe = createOfflineNetworkState(preference, physical).subscribe(
        (state) => {
          report();
          if (state.isConnected !== false) void installGames(workers);
        }
      );
    });
  };
  const cancelTimer = scheduleStartAfterReveal({
    opening,
    timers,
    isDisposed: () => disposed,
    start,
  });
  onCleanup(() => {
    disposed = true;
    cancelTimer();
    unsubscribe?.();
    workers.removeEventListener('controllerchange', report);
  });
}

export async function applyGameUpdate(reload: () => void): Promise<void> {
  const workers: ServiceWorkerContainer | undefined =
    typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  if (!workers?.controller) {
    reload();
    return;
  }
  try {
    const registration = await workers.getRegistration();
    if (!registration?.active?.scriptURL.endsWith('/offline-play.js')) {
      reload();
      return;
    }
    if (!registration.waiting && !registration.installing)
      await registration.update();
    const next = registration.waiting ?? registration.installing;
    if (!next) {
      reload();
      return;
    }
    const activate = () => {
      if (next.state === 'installed') {
        workers.addEventListener('controllerchange', reload, { once: true });
        next.postMessage('apply-game-update');
      }
    };
    next.addEventListener('statechange', activate);
    activate();
  } catch {
    return;
  }
}
