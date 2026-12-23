// @io-wall-ok storage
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

function persistentStorage(prefix: string): SecureStorage {
  return wrapSecureStorage({
    peekItem(key: string): string | null {
      if (typeof globalThis.localStorage === 'undefined') return null;
      const physicalKey = prefix + key;
      return (
        globalThis.localStorage.getItem(physicalKey) ??
        sessionStorageOrUndefined()?.getItem(physicalKey) ??
        null
      );
    },
    getItem(key: string): Promise<string | null> {
      return new Promise<string | null>((resolve) => {
        assertLocalStorageAvailable();
        const physicalKey = prefix + key;
        const persisted = globalThis.localStorage.getItem(physicalKey);
        if (persisted !== null) {
          resolve(persisted);
          return;
        }
        const session = sessionStorageOrUndefined();
        const previous = session?.getItem(physicalKey) ?? null;
        if (previous !== null && session !== undefined) {
          globalThis.localStorage.setItem(physicalKey, previous);
          session.removeItem(physicalKey);
        }
        resolve(previous);
      });
    },
    setItem(key: string, value: string): Promise<void> {
      return new Promise<void>((resolve) => {
        assertLocalStorageAvailable();
        globalThis.localStorage.setItem(prefix + key, value);
        sessionStorageOrUndefined()?.removeItem(prefix + key);

        resolve();
      });
    },
    deleteItem(key: string): Promise<void> {
      return new Promise<void>((resolve) => {
        assertLocalStorageAvailable();
        globalThis.localStorage.removeItem(prefix + key);
        sessionStorageOrUndefined()?.removeItem(prefix + key);

        resolve();
      });
    },
    subscribe(listener: (key: string) => void): () => void {
      if (typeof globalThis.addEventListener !== 'function')
        return () => undefined;
      const onStorage = (event: StorageEvent): void => {
        if (event.storageArea !== globalThis.localStorage) return;
        if (event.key === null || !event.key.startsWith(prefix)) return;
        listener(event.key.slice(prefix.length));
      };
      globalThis.addEventListener('storage', onStorage);
      return () => {
        globalThis.removeEventListener('storage', onStorage);
      };
    },
  });
}

export function clearNamespacedWebSecureStorage(namespace: string): void {
  const prefix = `${namespace}.`;
  clearStorageKeysWithPrefix(globalThis.localStorage, prefix);
  clearStorageKeysWithPrefix(globalThis.sessionStorage, prefix);
}

function clearStorageKeysWithPrefix(
  storage: Storage | undefined,
  prefix: string
): void {
  if (storage === undefined) return;
  const toRemove: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) {
      toRemove.push(key);
    }
  }
  for (const key of toRemove) {
    storage.removeItem(key);
  }
}

function sessionStorageOrUndefined(): Storage | undefined {
  return typeof globalThis.sessionStorage === 'undefined'
    ? undefined
    : globalThis.sessionStorage;
}

function assertLocalStorageAvailable(): void {
  if (typeof globalThis.localStorage === 'undefined') {
    throw new Error(
      'localStorage is not available — SecureStorage cannot be used on this platform'
    );
  }
}
