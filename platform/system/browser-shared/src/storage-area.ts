export type StorageArea = {
  readonly get: (key: string) => string | null;
  readonly set: (key: string, value: string) => void;
  readonly setOrThrow?: (key: string, value: string) => void;
  readonly remove: (key: string) => void;
  readonly keys: () => readonly string[];
};

export type StorageAreaPort = StorageArea & {
  readonly isAvailable: () => boolean;
  readonly onChangeElsewhere: (hear: (key: string) => void) => () => void;
};

export function persistItem(
  area: StorageArea,
  key: string,
  value: string
): void {
  if (area.setOrThrow) area.setOrThrow(key, value);
  else area.set(key, value);
}

export function clearPrefix(area: StorageArea, prefix: string): void {
  for (const key of area.keys()) if (key.startsWith(prefix)) area.remove(key);
}

export function entriesWithPrefix(
  area: StorageArea,
  prefix: string
): Record<string, string> {
  return Object.fromEntries(
    area.keys().flatMap((key) => {
      const value = key.startsWith(prefix) ? area.get(key) : null;
      return value === null ? [] : [[key.slice(prefix.length), value]];
    })
  );
}
