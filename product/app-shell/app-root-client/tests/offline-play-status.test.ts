import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createInMemoryNetworkStatePort } from '@platform/device-shared/network-state';
import type { OfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { waitForOfflineInstall } from '@product/app-root-client/wait-for-offline-install';
import {
  offlinePlayStatus,
  prepareOfflinePlay,
} from '@product/app-root-client/wall-offline-play';
import { createRoot, flush } from 'solid-js';

const online: OfflineNetworkController = {
  isOffline: () => false,
  setOffline: () => undefined,
  subscribe: () => () => undefined,
  ready: () => Promise.resolve(),
  persisted: () => Promise.resolve(),
};

const production = process.env['PROD'];
const workers = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');

afterEach(() => {
  if (production === undefined) delete process.env['PROD'];
  else process.env['PROD'] = production;
  if (workers === undefined) Reflect.deleteProperty(navigator, 'serviceWorker');
  else Object.defineProperty(navigator, 'serviceWorker', workers);
});

// regression: settings-saved-games-row-arrives-late
test('the saved games row has its status before the opening is revealed', () => {
  process.env['PROD'] = '1';
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { controller: null, removeEventListener: () => undefined },
  });
  const dispose = createRoot((dispose) => {
    prepareOfflinePlay(
      { afterReveal: () => undefined },
      online,
      createInMemoryNetworkStatePort(),
      { setTimeout: () => undefined, clearTimeout: () => undefined }
    );
    return dispose;
  });
  flush();
  expect(offlinePlayStatus()).toBe('preparing');
  dispose();
});

function waitForDownloads() {
  const time = createHarnessClock();
  const listeners = new Set<() => void>();
  let installs = 0;
  const cancel = waitForOfflineInstall({
    timers: time.timers,
    progress: {
      observe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    start: () => {
      installs += 1;
    },
  });
  return {
    advance: time.clock.advance,
    download: () => {
      for (const listener of listeners) listener();
    },
    state: () => [installs, listeners.size],
    cancel,
  };
}

test('the offline library waits for a gap after the last opening download', () => {
  const visit = waitForDownloads();
  visit.advance(1_900);
  visit.download();
  visit.advance(1_999);
  expect(visit.state()).toEqual([0, 1]);
  visit.advance(1);
  expect(visit.state()).toEqual([1, 0]);
  visit.advance(30_000);
  expect(visit.state()).toEqual([1, 0]);
});

test('steady traffic cannot starve installation and a closed app stops waiting', () => {
  const visit = waitForDownloads();
  const closed = waitForDownloads();
  closed.cancel();
  for (let tick = 0; tick < 25; tick++) {
    visit.advance(1_000);
    visit.download();
    closed.advance(1_000);
  }
  expect(visit.state()).toEqual([1, 0]);
  expect(closed.state()).toEqual([0, 0]);
});
