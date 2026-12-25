import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  type AuthClientStorage,
  type BearerTokenStore,
  createBearerTokenStore,
} from '@platform/sign-in-inhouse-shared/bearer-token-store';
import { technicalKey } from '@product/product-identity-shared/technical-names';

export const AUTH_BEARER_STORAGE_KEY = technicalKey('auth.bearer');

export function createAppBearerTokenStore(
  storage: AuthClientStorage
): BearerTokenStore {
  return createBearerTokenStore({
    storage,
    storageKey: AUTH_BEARER_STORAGE_KEY,
  });
}

export function createSecureStoreAuthClientStorage(
  store: SecureStorageStore
): AuthClientStorage {
  return {
    getItem: (key) => store.getValue(key),
    setItem: (key, value) => {
      void store.write(key, value).catch(() => undefined);
    },
    removeItem: (key) => {
      void store.write(key, null).catch(() => undefined);
    },
    getItemAsync: (key) => store.hydrate(key),
    setItemAsync: (key, value) => store.write(key, value),
    deleteItemAsync: (key) => store.write(key, null),
  };
}
