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
        (map.has(key) ? 0 : key.length) +
        value.length -
        (map.get(key)?.length ?? 0);
      if (total > limit) throw quotaError();
      map.set(key, value);
    },
  };
  return storage;
}

describe('webStorageArea quota handling', () => {
  test('keeps existing entries and previous values when storage is full', () => {
    const storage = createLimitedStorage(64);
    const area = webStorageArea(() => storage);
    area.set('draft', 'x'.repeat(48));
    area.set('name', 'Bob');
    area.set('fresh', 'y'.repeat(16));
    area.set('name', 'y'.repeat(16));
    expect(area.get('draft')).toBe('x'.repeat(48));
    expect(area.get('name')).toBe('Bob');
    expect(area.get('fresh')).toBeNull();
  });

  test('does not suppress non-quota errors', () => {
    const storage = createLimitedStorage(64);
    storage.setItem = () => {
      throw new Error('blocked');
    };
    const area = webStorageArea(() => storage);
    expect(() => area.set('key', 'value')).toThrow('blocked');
  });

  test('does not throw when the value alone exceeds the quota', () => {
    const storage = createLimitedStorage(8);
    const area = webStorageArea(() => storage);
    expect(() => area.set('huge', 'x'.repeat(32))).not.toThrow();
    expect(area.get('huge')).toBeNull();
  });
});
