// @io-wall-ok storage
import type { StorageAreaPort } from '@platform/browser-shared/storage-area';
import { maybeMissing } from './maybe-missing';

function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('name' in error && error.name === 'QuotaExceededError') return true;
  return 'code' in error && (error.code === 22 || error.code === 1014);
}

export function webStorageArea(
  reach: () => Storage | null | undefined
): StorageAreaPort & {
  readonly setOrThrow: StorageAreaPort['set'];
} {
  const open = (): Storage => {
    const area = maybeMissing(reach());
    if (area === undefined) throw new Error('this page has no storage');
    return area;
  };
  const setOrThrow = (key: string, value: string) => open().setItem(key, value);
  return {
    setOrThrow,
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
        setOrThrow(key, value);
      } catch (error) {
        if (!isQuotaError(error)) throw error;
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
