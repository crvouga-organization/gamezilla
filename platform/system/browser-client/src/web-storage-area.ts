// @io-wall-ok storage
import type { StorageAreaPort } from '@platform/browser-shared/storage-area';
import { maybeMissing } from './maybe-missing';

function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const name = (error as { name?: unknown }).name;
  if (name === 'QuotaExceededError') return true;
  const code = (error as { code?: unknown }).code;
  return code === 22 || code === 1014;
}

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
    set: (key, value) => {
      try {
        open().setItem(key, value);
      } catch (error) {
        if (!isQuotaError(error)) throw error;
        const area = open();
        for (const other of area.keys()) if (other !== key) area.remove(other);
        try {
          area.setItem(key, value);
        } catch {
          // Storage stays full even after eviction; keep the page alive.
        }
      }
    },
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
