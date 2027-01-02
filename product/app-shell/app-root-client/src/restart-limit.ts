const FIRST_RETRY_MS = 60_000;
const LONGEST_RETRY_MS = 60 * 60_000;

type TabStorage = {
  readonly get: (key: string) => string | null | undefined;
  readonly set: (key: string, value: string) => void;
};

export function createRestartLimit(
  storage: TabStorage,
  key: string,
  now: () => number
) {
  const read = (id: string) => {
    const [release, count, at] = (storage.get(key) ?? '').split(' ');
    return release === id
      ? { count: Number(count) || 0, at: Number(at) || 0 }
      : { count: 0, at: 0 };
  };
  return {
    allows: (id: string): boolean => {
      const { count, at } = read(id);
      if (count === 0) return true;
      const wait = Math.min(
        FIRST_RETRY_MS * 2 ** (count - 1),
        LONGEST_RETRY_MS
      );
      return now() - at >= wait;
    },
    isFirst: (id: string): boolean => read(id).count === 0,
    record: (id: string): void => {
      storage.set(key, [id, read(id).count + 1, now()].join(' '));
    },
  };
}
