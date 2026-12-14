// @io-wall-ok network storage
import { createSignal } from 'solid-js';
import type { OfflineNetworkController } from './offline-network-controller';

type Availability = 'preparing' | 'ready' | 'unavailable';
const [availability, setAvailability] = createSignal<Availability>();

export { availability as offlinePlayStatus };

export function prepareOfflinePlay(preference: OfflineNetworkController): void {
  if (!('serviceWorker' in navigator)) {
    setAvailability('unavailable');
    return;
  }
  const workers = navigator.serviceWorker;
  const current = () =>
    workers.controller?.scriptURL.endsWith('/offline-play.js');
  const refresh = async (): Promise<void> => {
    if (current()) setAvailability('ready');
    if (preference.isOffline() || !navigator.onLine) {
      if (!current()) setAvailability('unavailable');
      return;
    }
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
      }
      if (registration.active && !installing) setAvailability('ready');
    } catch {
      if (!current()) setAvailability('unavailable');
    }
  };
  workers.addEventListener('controllerchange', () =>
    setAvailability(current() ? 'ready' : 'unavailable')
  );
  window.addEventListener('online', () => void refresh());
  void preference.ready().then(() => {
    preference.subscribe(() => void refresh());
    void refresh();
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
