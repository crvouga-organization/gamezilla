import {
  deviceStorageArea,
  tabStorageArea,
} from '@pkgs/browser-client-ts/web-storage-area';
import type { StorageAreaPort } from '@pkgs/browser-root-shared-ts/storage-area';
import { clearPrefix } from '@pkgs/browser-root-shared-ts/storage-area';
import { wrapSecureStorage } from '@pkgs/secure-storage-root-shared-ts/contract';
import type { SecureStorage } from '@pkgs/secure-storage-root-shared-ts/interface';

export function createWebSecureStorage(): SecureStorage {
  return persistentStorage('');
}

export function createNamespacedWebSecureStorage(
  namespace: string
): SecureStorage {
  return persistentStorage(`${namespace}.`);
}

function mustPersist(): StorageAreaPort {
  if (!deviceStorageArea.isAvailable()) {
    throw new Error(
      'localStorage is not available — SecureStorage cannot be used on this platform'
    );
  }
  return deviceStorageArea;
}

function fromEarlierVersions(key: string): string | null {
  return tabStorageArea.isAvailable() ? tabStorageArea.get(key) : null;
}

function forgetInTab(key: string): void {
  if (tabStorageArea.isAvailable()) tabStorageArea.remove(key);
}

function persistentStorage(prefix: string): SecureStorage {
  return wrapSecureStorage({
    peekItem(key: string): string | null {
      if (!deviceStorageArea.isAvailable()) return null;
      const physicalKey = prefix + key;
      return (
        deviceStorageArea.get(physicalKey) ?? fromEarlierVersions(physicalKey)
      );
    },
    async getItem(key: string): Promise<string | null> {
      const area = mustPersist();
      const physicalKey = prefix + key;
      const persisted = area.get(physicalKey);
      if (persisted !== null) return persisted;
      const previous = fromEarlierVersions(physicalKey);
      if (previous !== null) {
        area.set(physicalKey, previous);
        forgetInTab(physicalKey);
      }
      return previous;
    },
    async setItem(key: string, value: string): Promise<void> {
      mustPersist().set(prefix + key, value);
      forgetInTab(prefix + key);
    },
    async deleteItem(key: string): Promise<void> {
      mustPersist().remove(prefix + key);
      forgetInTab(prefix + key);
    },
    subscribe: (listener) =>
      deviceStorageArea.onChangeElsewhere((key) => {
        if (key.startsWith(prefix)) listener(key.slice(prefix.length));
      }),
  });
}

export function clearNamespacedWebSecureStorage(namespace: string): void {
  for (const area of [deviceStorageArea, tabStorageArea])
    if (area.isAvailable()) clearPrefix(area, `${namespace}.`);
}
