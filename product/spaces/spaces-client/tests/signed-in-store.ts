import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';

export function signedInStore(
  userId: string,
  storageFull: boolean
): SecureStorageStore {
  return new SecureStorageStore({
    getItem: (key) =>
      Promise.resolve(key.startsWith('space.game-browse.') ? null : userId),
    setItem: () =>
      storageFull
        ? Promise.reject(new Error('storage is full'))
        : Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
}
