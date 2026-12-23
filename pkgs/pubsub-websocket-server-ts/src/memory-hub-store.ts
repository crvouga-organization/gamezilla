import type { HubStore } from './hub';

export function createMemoryHubStore(): HubStore {
  const initialEntries: readonly (readonly [string, unknown])[] = [];
  const entries = new Map(initialEntries);
  return {
    get: (key) => Promise.resolve(entries.get(key)),
    put: (values) =>
      new Promise<void>((resolve) => {
        for (const [key, value] of Object.entries(values))
          entries.set(key, value);

        resolve();
      }),
    delete: (keys) =>
      new Promise<void>((resolve) => {
        for (const key of keys) entries.delete(key);

        resolve();
      }),
    keys: (prefix) =>
      new Promise((resolve) => {
        resolve(
          [...entries.keys()].filter((key) => key.startsWith(prefix)).sort()
        );
      }),
  };
}
