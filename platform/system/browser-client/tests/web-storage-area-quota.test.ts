import { describe, expect, test } from 'bun:test';
import { webStorageArea } from '@platform/browser-client/web-storage-area';

function quotaError(): Error {
  const error = new Error('quota exceeded');
  error.name = 'QuotaExceededError';
  return error;
}

function createLimitedStorage(limit: number): Storage {
  const map = new Map<string, string>();
  const storage = {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      const total =
        [...map.entries()].reduce(
          (sum, [k, v]) => sum + k.length + v.length,
          0
        ) +
        key.length +
        value.length -
        (map.get(key)?.length ?? 0);
      if (total > limit) throw quotaError();
      map.set(key, value);
    },
  };
  return storage;
}

describe('webStorageArea quota handling', () => {
  test('evicts stale entries and retries when storage is full', () => {
    const area = webStorageArea(() => createLimitedStorage(64));
    area.set('stale', 'x'.repeat(48));
    area.set('fresh', 'y'.repeat(16));
    expect(area.get('fresh')).toBe('y'.repeat(16));
  });

  test('does not throw when the value alone exceeds the quota', () => {
    const area = webStorageArea(() => createLimitedStorage(8));
    expect(() => area.set('huge', 'x'.repeat(32))).not.toThrow();
    expect(area.get('huge')).toBeNull();
  });
});
