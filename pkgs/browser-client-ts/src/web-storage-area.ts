// @io-wall-ok storage
import type { StorageAreaPort } from '@pkgs/browser-root-shared-ts/storage-area';
import { maybeMissing } from './maybe-missing';

export function webStorageArea(
  reach: () => Storage | null | undefined
): StorageAreaPort {
  const open = (): Storage => {
    const area = maybeMissing(reach());
    if (area === undefined) throw new Error('this page has no storage');
    return area;
  };
  return {
    isAvailable: () => {
      try {
        return maybeMissing(reach()) !== undefined;
      } catch {
        return false;
      }
    },
    get: (key) => open().getItem(key),
    set: (key, value) => open().setItem(key, value),
    remove: (key) => open().removeItem(key),
    keys: () => {
      const area = open();
      return Array.from({ length: area.length }, (_, at) =>
        area.key(at)
      ).filter((key) => key !== null);
    },
    onChangeElsewhere: (hear) => {
      if (typeof globalThis.addEventListener !== 'function')
        return () => undefined;
      const changed = ({ key, storageArea }: StorageEvent): void => {
        if (key !== null && storageArea === reach()) hear(key);
      };
      globalThis.addEventListener('storage', changed);
      return () => globalThis.removeEventListener('storage', changed);
    },
  };
}

export const deviceStorageArea = webStorageArea(() => globalThis.localStorage);
export const tabStorageArea = webStorageArea(() => globalThis.sessionStorage);
