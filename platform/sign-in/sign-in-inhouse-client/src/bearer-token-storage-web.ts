import {
  type AuthClientStorage,
  createInMemoryAuthClientStorage,
} from '@pkgs/auth-inhouse-shared-ts/bearer-token-store';
import { deviceStorageArea } from '@pkgs/browser-client-ts/web-storage-area';
import { clearPrefix } from '@pkgs/browser-root-shared-ts/storage-area';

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
