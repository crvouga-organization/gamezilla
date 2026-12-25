import { tryAcquireSyncOwnerLease } from '@libs/app-root-shared-ts/sync-owner-lock';
import {
  deviceStorageArea,
  tabStorageArea,
} from '@pkgs/browser-client-ts/web-storage-area';
import { webTabLocks } from '@pkgs/browser-client-ts/web-tab-locks';
import type { StorageArea } from '@pkgs/browser-root-shared-ts/storage-area';
import type { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import {
  createSessionIdentityPort,
  type IdentityStorage,
} from '@pkgs/uuid-shared-ts/session-identity';

function browserStorage(area: StorageArea): IdentityStorage {
  return {
    read: async (key) => area.get(key),
    write: async (key, value) => {
      if (value === null) area.remove(key);
      else area.set(key, value);
    },
  };
}

export function wallSessionIdentity(storage?: SecureStorageStore) {
  if (storage !== undefined)
    return createSessionIdentityPort({
      storage: {
        read: (key) => storage.storage.getItem(key),
        write: (key, value) => storage.write(key, value),
      },
    });
  return createSessionIdentityPort({
    storage: browserStorage(deviceStorageArea),
    tabStorage: browserStorage(tabStorageArea),
    claim: (key) => tryAcquireSyncOwnerLease(webTabLocks(), key, true),
  });
}
