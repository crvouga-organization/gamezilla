// @io-wall-ok storage
import {
  type AuthClientStorage,
  createInMemoryAuthClientStorage,
} from '@pkgs/auth-inhouse-shared-ts/bearer-token-store';

export function createNamespacedAuthClientStorage(
  namespace: string
): AuthClientStorage {
  const prefix = `${namespace}.`;
  if (typeof globalThis.localStorage === 'undefined') {
    return createInMemoryAuthClientStorage();
  }
  const store = globalThis.localStorage;
  return {
    getItem: (key) => store.getItem(prefix + key),
    setItem: (key, value) => {
      store.setItem(prefix + key, value);
    },
    removeItem: (key) => {
      store.removeItem(prefix + key);
    },
  };
}

function readLocalStorage(): Storage | undefined {
  return globalThis.localStorage;
}

export function clearNamespacedAuthClientStorage(namespace: string): void {
  const storage = readLocalStorage();
  if (storage === undefined) return;
  const toRemove: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(`${namespace}.`) === true) {
      toRemove.push(key);
    }
  }
  for (const key of toRemove) {
    storage.removeItem(key);
  }
}
