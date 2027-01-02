// @io-wall-ok network build

import { webServiceWorkers } from '@platform/browser-client/web-service-workers';
import { tabStorageArea } from '@platform/browser-client/web-storage-area';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import {
  createRescue,
  RESCUE_EVERY_MS,
} from '@product/app-root-client/release-rescue';

const LAST_TRIED = 'live-update-rescue';

async function read(path: string): Promise<string> {
  const response = await fetch(path, {
    cache: 'no-store',
    credentials: 'omit',
  });
  return response.ok ? response.text() : '';
}

async function savedCopy(): Promise<ServiceWorkerRegistration | undefined> {
  return webServiceWorkers()?.getRegistration();
}

function createWatch(): () => void {
  let isWatching = false;
  let isLooking = false;
  return () => {
    if (isWatching) return;
    isWatching = true;
    const rescue = createRescue({
      running: document
        .querySelector('meta[name="client-build"]')
        ?.getAttribute('content'),
      read,
      worker: savedCopy,
      startWaiting: async () =>
        (await savedCopy())?.waiting?.postMessage('apply-game-update'),
      lastTried: {
        get: () => tabStorageArea.get(LAST_TRIED),
        set: (release) => tabStorageArea.set(LAST_TRIED, release),
      },
      reload: () => location.reload(),
    });
    const look = (): void => {
      if (isLooking) return;
      isLooking = true;
      void rescue()
        .catch(() => false)
        .then((isRestarting) => {
          isLooking = isRestarting;
        });
    };
    look();
    wallTimers.setInterval(look, RESCUE_EVERY_MS);
  };
}

const watch = createWatch();

export function rescueWithNextRelease(): void {
  if (import.meta.env.PROD) watch();
}
