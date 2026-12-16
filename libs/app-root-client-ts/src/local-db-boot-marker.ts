// @io-wall-ok storage

const LOCAL_DB_READY_KEY = 'product.local-db.ready';

export function hasAnyPriorLocalDatabase(): boolean {
  try {
    return globalThis.localStorage?.getItem(LOCAL_DB_READY_KEY) !== null;
  } catch {
    return true;
  }
}

export function hasPriorLocalDatabase(userId: string): boolean {
  try {
    return globalThis.localStorage?.getItem(LOCAL_DB_READY_KEY) === userId;
  } catch {
    return true;
  }
}

export function markLocalDatabaseReady(userId: string): boolean {
  try {
    globalThis.localStorage?.setItem(LOCAL_DB_READY_KEY, userId);
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDatabaseReady(): boolean {
  try {
    globalThis.localStorage?.removeItem(LOCAL_DB_READY_KEY);
    return true;
  } catch {
    return false;
  }
}
