import {
  type AuthClientStorage,
  createInMemoryAuthClientStorage,
} from '@platform/sign-in-inhouse-shared/bearer-token-store';
import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
import { clearPrefix } from '@platform/browser-shared/storage-area';

export function createNamespacedAuthClientStorage(
  namespace: string
): AuthClientStorage {
  const prefix = `${namespace}.`;
  if (!deviceStorageArea.isAvailable())
    return createInMemoryAuthClientStorage();
  return {
    getItem: (key) => deviceStorageArea.get(prefix + key),
    setItem: (key, value) => deviceStorageArea.set(prefix + key, value),
    removeItem: (key) => deviceStorageArea.remove(prefix + key),
  };
}

export function clearNamespacedAuthClientStorage(namespace: string): void {
  if (deviceStorageArea.isAvailable())
    clearPrefix(deviceStorageArea, `${namespace}.`);
}
