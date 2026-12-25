import { deviceStorageArea } from '@platform/browser-client/web-storage-area';

const LOCAL_DB_READY_KEY = 'product.local-db.ready';

export function hasAnyPriorLocalDatabase(): boolean {
  try {
    return deviceStorageArea.get(LOCAL_DB_READY_KEY) !== null;
  } catch {
    return true;
  }
}

export function hasPriorLocalDatabase(userId: string): boolean {
  try {
    return deviceStorageArea.get(LOCAL_DB_READY_KEY) === userId;
  } catch {
    return true;
  }
}

export function markLocalDatabaseReady(userId: string): boolean {
  try {
    deviceStorageArea.set(LOCAL_DB_READY_KEY, userId);
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDatabaseReady(): boolean {
  try {
    deviceStorageArea.remove(LOCAL_DB_READY_KEY);
    return true;
  } catch {
    return false;
  }
}
