// @io-wall-ok platform build
import { webCacheStorage } from '@platform/browser-client/web-cache-storage';
import { webServiceWorkers } from '@platform/browser-client/web-service-workers';
import type { Timers } from '@platform/clock-shared/types';
import type { NetworkStatePort } from '@platform/device-shared/network-state';
import { createSignal, onCleanup } from 'solid-js';

import type { OfflineNetworkController } from './offline-network-controller';
import { createOfflineNetworkState } from './offline-network-state';
import { parsePublishedPage } from './release-signal';
import { wallStartupProgress } from './startup-progress';
import { waitForOfflineInstall } from './wait-for-offline-install';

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
  physical: NetworkStatePort,
  timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>
): void {
  if (!import.meta.env.PROD || import.meta.env.MODE === 'mobile') return;
  const workers = webServiceWorkers();
  if (workers === null) {
    setAvailability('unavailable');
    return;
  }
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
  let cancelTimer: (() => void) | undefined;
  opening?.afterReveal(() => {
    if (!disposed)
      cancelTimer = waitForOfflineInstall({
        timers,
        progress: wallStartupProgress,
        start,
      });
  });
  onCleanup(() => {
    disposed = true;
    cancelTimer?.();
    unsubscribe?.();
    workers.removeEventListener('controllerchange', report);
  });
}

function waitForUpdate(
  workers: ServiceWorkerContainer,
  next: ServiceWorker,
  signal: AbortSignal
): Promise<boolean> {
  return new Promise((resolve) => {
    const changed = () => {
      if (workers.controller === next) resolve(true);
    };
    let requested = false;
    const activate = () => {
      if (next.state === 'redundant') return resolve(false);
      if (next.state !== 'installed' || requested) return;
      requested = true;
      try {
        next.postMessage('apply-game-update');
      } catch {
        resolve(false);
      }
    };
    signal.addEventListener('abort', () => resolve(false), { once: true });
    workers.addEventListener('controllerchange', changed, { signal });
    next.addEventListener('statechange', activate, { signal });
    changed();
    activate();
  });
}

async function updateOfflineGames(
  workers: ServiceWorkerContainer,
  signal: AbortSignal
): Promise<boolean> {
  const registration = await workers.getRegistration();
  if (signal.aborted) return false;
  if (!registration?.active?.scriptURL.endsWith('/offline-play.js'))
    return true;
  if (!registration.waiting && !registration.installing)
    await registration.update();
  if (signal.aborted) return false;
  const next = registration.waiting ?? registration.installing;
  return next ? waitForUpdate(workers, next, signal) : true;
}

export function prepareGameUpdate(
  signal: AbortSignal
): Promise<boolean> | null {
  const workers = webServiceWorkers();
  return workers?.controller ? updateOfflineGames(workers, signal) : null;
}

export async function isNextReleaseOpenable(): Promise<boolean> {
  const ledger = await webCacheStorage()?.open('offline-running');
  const [running, waiting] = await Promise.all(
    ['/running', '/waiting'].map(async (role) => {
      const named = await ledger?.match(role);
      return named?.text();
    })
  );
  return running !== undefined && waiting !== undefined && running !== waiting;
}

function waitForDownload(
  next: ServiceWorker,
  signal: AbortSignal
): Promise<boolean> {
  return new Promise((resolve) => {
    const report = () => {
      if (next.state === 'redundant') resolve(false);
      else if (next.state !== 'installing') resolve(true);
    };
    signal.addEventListener('abort', () => resolve(false), { once: true });
    next.addEventListener('statechange', report, { signal });
    report();
  });
}

async function isReleaseHeld(client: string): Promise<boolean> {
  const storage = webCacheStorage();
  const ledger = await storage?.open('offline-running');
  for (const role of ['/waiting', '/running']) {
    const cacheName = await (await ledger?.match(role))?.text();
    if (cacheName === undefined) continue;
    const page = await storage?.match('/', { cacheName, ignoreVary: true });
    if (page && parsePublishedPage(await page.text())?.client === client)
      return true;
  }
  return false;
}

/**
 * Says whether this browser now holds the release named `client`. For some
 * seconds after a release the servers still hand out the worker of the one
 * before it, so finding nothing to download does not mean it arrived.
 */
export async function downloadGameUpdate(
  client: string,
  signal: AbortSignal
): Promise<boolean> {
  const registration = await webServiceWorkers()?.getRegistration();
  if (!registration?.active?.scriptURL.endsWith('/offline-play.js'))
    return true;
  if (await isReleaseHeld(client)) return true;
  await registration.update();
  if (signal.aborted) return false;
  const next = registration.installing ?? registration.waiting;
  if (next && !(await waitForDownload(next, signal))) return false;
  return isReleaseHeld(client);
}
