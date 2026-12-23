// @io-wall-ok storage

const LOCAL_DB_READY_KEY = 'product.local-db.ready';

function browserLocalStorage(): Storage | undefined {
  return globalThis.localStorage;
}

export function hasAnyPriorLocalDatabase(): boolean {
  try {
    return browserLocalStorage()?.getItem(LOCAL_DB_READY_KEY) !== null;
  } catch {
    return true;
  }
}

export function hasPriorLocalDatabase(userId: string): boolean {
  try {
    return browserLocalStorage()?.getItem(LOCAL_DB_READY_KEY) === userId;
  } catch {
    return true;
  }
}

export function markLocalDatabaseReady(userId: string): boolean {
  try {
    browserLocalStorage()?.setItem(LOCAL_DB_READY_KEY, userId);
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDatabaseReady(): boolean {
  try {
    browserLocalStorage()?.removeItem(LOCAL_DB_READY_KEY);
    return true;
  } catch {
    return false;
  }
}
