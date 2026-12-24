import { webCacheStorage } from '@platform/browser-client/web-cache-storage';
import { webPrivateFiles } from '@platform/browser-client/web-private-files';
import type { CacheStorageLike } from '@platform/object-store-opfs-shared/impl-cache-api';
import { createCacheApiObjectStore } from '@platform/object-store-opfs-shared/impl-cache-api';
import { createOpfsObjectStore } from '@platform/object-store-opfs-shared/impl-opfs';
import type { OpfsDirHandle } from '@platform/object-store-opfs-shared/opfs';
import type { ObjectStore } from '@platform/object-store-shared/interface';

const OPFS_DIR_METHODS = [
  'getFileHandle',
  'getDirectoryHandle',
  'removeEntry',
  'keys',
] as const;

function isOpfsDirHandle(value: unknown): value is OpfsDirHandle {
  return (
    typeof value === 'object' &&
    value !== null &&
    OPFS_DIR_METHODS.every(
      (name) => typeof Reflect.get(value, name) === 'function'
    )
  );
}

export function wallOpfsRoot(): (() => Promise<OpfsDirHandle>) | null {
  const openRoot = webPrivateFiles();
  if (openRoot === null) return null;
  return async () => {
    const root: unknown = await openRoot();
    if (!isOpfsDirHandle(root)) {
      throw new Error(
        'wallOpfsRoot: navigator.storage.getDirectory did not return a directory handle'
      );
    }
    return root;
  };
}

export function wallCacheStorage(): CacheStorageLike | null {
  return webCacheStorage();
}

export function createBrowserObjectStore(options: {
  readonly baseDir: string;
}): ObjectStore {
  const getRoot = wallOpfsRoot();
  if (getRoot !== null) {
    return createOpfsObjectStore({ baseDir: options.baseDir, getRoot });
  }
  const caches = wallCacheStorage();
  if (caches !== null) {
    return createCacheApiObjectStore({ baseDir: options.baseDir, caches });
  }
  throw new Error(
    'createBrowserObjectStore: neither OPFS nor Cache API is available'
  );
}
