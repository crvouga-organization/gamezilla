import { tryAcquireSyncOwnerLease } from '@product/app-root-shared/sync-owner-lock';
import {
  deviceStorageArea,
  tabStorageArea,
} from '@platform/browser-client/web-storage-area';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { StorageArea } from '@platform/browser-shared/storage-area';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  createSessionIdentityPort,
  type IdentityStorage,
} from '@platform/uuid-shared/session-identity';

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
