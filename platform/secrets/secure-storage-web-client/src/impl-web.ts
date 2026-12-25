import { webBrowserPorts } from '@pkgs/browser-client-ts/web-browser-ports';
import {
  deviceStorageArea,
  tabStorageArea,
} from '@pkgs/browser-client-ts/web-storage-area';
import type { BrowserPorts } from '@pkgs/browser-root-shared-ts/browser-ports';
import type { StorageAreaPort } from '@pkgs/browser-root-shared-ts/storage-area';
import { clearPrefix } from '@pkgs/browser-root-shared-ts/storage-area';
import { wrapSecureStorage } from '@pkgs/secure-storage-root-shared-ts/contract';
import type { SecureStorage } from '@pkgs/secure-storage-root-shared-ts/interface';

type SecureStoragePorts = Pick<BrowserPorts, 'deviceArea' | 'tabArea' | 'page'>;

export function createWebSecureStorage(
  ports: SecureStoragePorts = webBrowserPorts()
): SecureStorage {
  return persistentStorage('', ports);
}

export function createNamespacedWebSecureStorage(
  namespace: string,
  ports: SecureStoragePorts = webBrowserPorts()
): SecureStorage {
  return persistentStorage(`${namespace}.`, ports);
}

function availabilityCheckOf(area: StorageAreaPort): () => void {
  return () => {
    if (!area.isAvailable())
      throw new Error(
        'localStorage is not available — SecureStorage cannot be used on this platform'
      );
  };
}

function onChangeByOthers(
  { deviceArea, page }: SecureStoragePorts,
  known: ReadonlySet<string>,
  hear: (physicalKey: string) => void
): () => void {
  const stops = [
    deviceArea.onChangeElsewhere(hear),
    page.onReturn((isRestored) => {
      if (isRestored) for (const key of known) hear(key);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

function persistentStorage(
  prefix: string,
  ports: SecureStoragePorts
): SecureStorage {
  const { deviceArea, tabArea } = ports;
  const known = new Set<string>();
  const assertLocalStorageAvailable = availabilityCheckOf(deviceArea);
  const physical = (key: string): string => {
    known.add(prefix + key);
    return prefix + key;
  };
  const fromEarlierVersions = (key: string): string | null =>
    tabArea.isAvailable() ? tabArea.get(key) : null;
  const forgetInTab = (key: string): void => {
    if (tabArea.isAvailable()) tabArea.remove(key);
  };
  return wrapSecureStorage({
    peekItem(key: string): string | null {
      const physicalKey = physical(key);
      if (!deviceArea.isAvailable()) return null;
      return deviceArea.get(physicalKey) ?? fromEarlierVersions(physicalKey);
    },
    async getItem(key: string): Promise<string | null> {
      const physicalKey = physical(key);
      assertLocalStorageAvailable();
      const persisted = deviceArea.get(physicalKey);
      if (persisted !== null) return persisted;
      const previous = fromEarlierVersions(physicalKey);
      if (previous !== null) {
        deviceArea.set(physicalKey, previous);
        forgetInTab(physicalKey);
      }
      return previous;
    },
    async setItem(key: string, value: string): Promise<void> {
      const physicalKey = physical(key);
      assertLocalStorageAvailable();
      deviceArea.set(physicalKey, value);
      forgetInTab(physicalKey);
    },
    async deleteItem(key: string): Promise<void> {
      const physicalKey = physical(key);
      assertLocalStorageAvailable();
      deviceArea.remove(physicalKey);
      forgetInTab(physicalKey);
    },
    subscribe: (listener) =>
      onChangeByOthers(ports, known, (key) => {
        if (key.startsWith(prefix)) listener(key.slice(prefix.length));
      }),
  });
}

export function clearNamespacedWebSecureStorage(namespace: string): void {
  for (const area of [deviceStorageArea, tabStorageArea])
    if (area.isAvailable()) clearPrefix(area, `${namespace}.`);
}
