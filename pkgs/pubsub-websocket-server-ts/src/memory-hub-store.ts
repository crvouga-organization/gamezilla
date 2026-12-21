import type { HubStore } from './hub';

export function createMemoryHubStore(): HubStore {
  const entries = new Map<string, unknown>();
  return {
    get: async (key) => {
      return entries.get(key);
    },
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
