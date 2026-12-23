import type { StorageAreaPort } from './storage-area';

export type InMemoryStorageArea = StorageAreaPort & {
  readonly changeElsewhere: (key: string, value: string | null) => void;
  readonly refuse: () => void;
};

export function createInMemoryStorageArea(
  entries: Readonly<Record<string, string>> = {}
): InMemoryStorageArea {
  const values = new Map(Object.entries(entries));
  const hearers = new Set<(key: string) => void>();
  const state = { isRefused: false };
  const reach = (): Map<string, string> => {
    if (state.isRefused)
      throw new DOMException('storage is not allowed', 'SecurityError');
    return values;
  };
  const put = (key: string, value: string | null): void => {
    if (value === null) reach().delete(key);
    else reach().set(key, value);
  };
  return {
    isAvailable: () => !state.isRefused,
    get: (key) => reach().get(key) ?? null,
    set: put,
    remove: (key) => put(key, null),
    keys: () => [...reach().keys()],
    onChangeElsewhere: (hear) => {
      hearers.add(hear);
      return () => hearers.delete(hear);
    },
    changeElsewhere: (key, value) => {
      put(key, value);
      for (const hear of hearers) hear(key);
    },
    refuse: () => {
      state.isRefused = true;
    },
  };
}
