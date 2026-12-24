import { afterEach, expect, test } from 'bun:test';
import type { OfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import {
  offlinePlayStatus,
  prepareOfflinePlay,
} from '@product/app-root-client/wall-offline-play';
import { createInMemoryNetworkStatePort } from '@platform/device-shared/network-state';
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
