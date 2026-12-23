import type { BrowserThread } from './browser-thread';

const ON_THE_WAY_MS = 1;
export const AREA_LIMIT = 5 * 1024 * 1024;

export type AreaEvent = {
  readonly key: string | null;
  readonly oldValue: string | null;
  readonly newValue: string | null;
  readonly storageArea: object;
};

export type AreaReader = {
  readonly thread: BrowserThread;
  readonly hear: (event: AreaEvent) => void;
};

export type SimulatedArea = {
  readonly length: number;
  readonly key: (at: number) => string | null;
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
  readonly removeItem: (key: string) => void;
  readonly clear: () => void;
};

type Values = Map<string, string>;

export type AreaStore = {
  readonly openFor: (reader: AreaReader) => SimulatedArea;
  readonly values: () => ReadonlyMap<string, string>;
  readonly limitTo: (spareCharacters: number | null) => void;
  readonly evict: () => void;
  readonly saveNow: () => void;
  readonly loseUnsaved: () => boolean;
};

function sizeOf(values: Values): number {
  return [...values].reduce(
    (sum, [key, value]) => sum + key.length + value.length,
    0
  );
}

type Change = Pick<AreaEvent, 'key' | 'newValue'> & {
  readonly by: AreaReader | null;
};

export function createAreaStore({
  saveLater,
}: {
  readonly saveLater: (save: () => void) => void;
}): AreaStore {
  const values: Values = new Map();
  const readers = new Map<AreaReader, SimulatedArea>();
  const state = {
    limit: AREA_LIMIT,
    saved: new Map<string, string>(),
    isSaving: false,
  };
  const save = (): void => {
    state.saved = new Map(values);
    state.isSaving = false;
  };
  const replaceAll = (next: ReadonlyMap<string, string>): void => {
    values.clear();
    for (const [key, value] of next) values.set(key, value);
  };
  const changed = ({ by, key, newValue }: Change, oldValue: string | null) => {
    if (!state.isSaving) {
      state.isSaving = true;
      saveLater(save);
    }
    for (const [reader, storageArea] of readers)
      if (reader !== by)
        reader.thread.later(
          () => reader.hear({ key, oldValue, newValue, storageArea }),
          ON_THE_WAY_MS
        );
  };
  const put = (by: AreaReader, key: string, value: string): void => {
    const oldValue = values.get(key) ?? null;
    if (oldValue === value) return;
    const growth =
      value.length - (oldValue === null ? -key.length : oldValue.length);
    if (growth > 0 && sizeOf(values) + growth > state.limit)
      throw new DOMException('the area is full', 'QuotaExceededError');
    values.set(key, value);
    changed({ by, key, newValue: value }, oldValue);
  };
  return {
    openFor: (reader) => {
      const touched = (): Values => {
        reader.thread.touch();
        return values;
      };
      const area: SimulatedArea = {
        get length() {
          return touched().size;
        },
        key: (at) => [...touched().keys()][at] ?? null,
        getItem: (key) => touched().get(String(key)) ?? null,
        setItem: (key, value) => {
          touched();
          put(reader, String(key), String(value));
        },
        removeItem: (key) => {
          const oldValue = touched().get(String(key));
          if (oldValue === undefined) return;
          values.delete(String(key));
          changed({ by: reader, key: String(key), newValue: null }, oldValue);
        },
        clear: () => {
          if (touched().size === 0) return;
          values.clear();
          changed({ by: reader, key: null, newValue: null }, null);
        },
      };
      readers.set(reader, area);
      reader.thread.onEnd(() => readers.delete(reader));
      return area;
    },
    values: () => values,
    limitTo: (spareCharacters) => {
      state.limit =
        spareCharacters === null
          ? AREA_LIMIT
          : sizeOf(values) + spareCharacters;
    },
    evict: () => {
      values.clear();
      save();
    },
    saveNow: save,
    loseUnsaved: () => {
      const hasLost =
        values.size !== state.saved.size ||
        [...values].some(([key, value]) => state.saved.get(key) !== value);
      replaceAll(state.saved);
      return hasLost;
    },
  };
}
