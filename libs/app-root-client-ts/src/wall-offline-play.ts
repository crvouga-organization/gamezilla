// @io-wall-ok platform build
import type { NetworkStatePort } from '@pkgs/device-shared-ts/network-state';
import { createSignal, onCleanup } from 'solid-js';

import type { OfflineNetworkController } from './offline-network-controller';
import { createOfflineNetworkState } from './offline-network-state';

type Availability = 'preparing' | 'ready' | 'unavailable';
const [availability, setAvailability] = createSignal<Availability | undefined>(
  undefined,
  { ownedWrite: true }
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

export function prepareOfflinePlay(
  opening: { afterReveal: (callback: () => void) => void } | null,
  preference: OfflineNetworkController,
  physical: NetworkStatePort
): void {
  if (!import.meta.env.PROD || import.meta.env.MODE === 'mobile') return;
  if (!('serviceWorker' in navigator)) {
    setAvailability('unavailable');
    return;
  }
  const workers = navigator.serviceWorker;
  const connected = !preference.isOffline() && navigator.onLine !== false;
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
  onCleanup(() => {
    disposed = true;
    unsubscribe?.();
    workers.removeEventListener('controllerchange', report);
  });
  opening?.afterReveal(() => {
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
  });
}

export async function applyGameUpdate(reload: () => void): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller)
    return reload();
  const workers = navigator.serviceWorker;
  try {
    const registration = await workers.getRegistration();
    if (!registration?.active?.scriptURL.endsWith('/offline-play.js'))
      return reload();
    if (!registration.waiting && !registration.installing)
      await registration.update();
    const next = registration.waiting ?? registration.installing;
    if (!next) return reload();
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
