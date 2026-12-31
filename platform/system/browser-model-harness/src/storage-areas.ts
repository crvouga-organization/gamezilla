import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import { createQuota } from './browser-faults';
import type { BrowserThread } from './browser-thread';
import type { Arrivals, Lasts } from './pace';
import { inOrder } from './pace';

const AREA_LIMIT = 5 * 1024 * 1024;

type AreaEvent = {
  readonly key: string | null;
  readonly oldValue: string | null;
  readonly newValue: string | null;
  readonly storageArea: object;
};

type AreaReader = {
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
  readonly limitTo: (spareCharacters: number | null, thenMs?: number) => void;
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

function areaFor(
  reader: AreaReader,
  store: {
    readonly values: Values;
    readonly put: (by: AreaReader, key: string, value: string) => void;
    readonly changed: (change: Change, oldValue: string | null) => void;
  }
): SimulatedArea {
  const touched = (): Values => {
    reader.thread.touch();
    return store.values;
  };
  return {
    get length() {
      return touched().size;
    },
    key: (at) => [...touched().keys()][at] ?? null,
    getItem: (key) => touched().get(String(key)) ?? null,
    setItem: (key, value) => {
      touched();
      store.put(reader, String(key), String(value));
    },
    removeItem: (key) => {
      const name = String(key);
      const oldValue = touched().get(name);
      if (oldValue === undefined) return;
      store.values.delete(name);
      store.changed({ by: reader, key: name, newValue: null }, oldValue);
    },
    clear: () => {
      if (touched().size === 0) return;
      store.values.clear();
      store.changed({ by: reader, key: null, newValue: null }, null);
    },
  };
}

function savedCopy(
  values: Values,
  saveLater: (save: () => void) => void
): Pick<AreaStore, 'saveNow' | 'loseUnsaved'> & {
  readonly saveSoon: () => void;
} {
  const copy = { saved: new Map<string, string>(), isSaving: false };
  const saveNow = (): void => {
    copy.saved = new Map(values);
    copy.isSaving = false;
  };
  return {
    saveNow,
    saveSoon: () => {
      if (copy.isSaving) return;
      copy.isSaving = true;
      saveLater(saveNow);
    },
    loseUnsaved: () => {
      const hasLost =
        values.size !== copy.saved.size ||
        [...values].some(([key, value]) => copy.saved.get(key) !== value);
      values.clear();
      for (const [key, value] of copy.saved) values.set(key, value);
      return hasLost;
    },
  };
}

type Reading = {
  readonly storageArea: SimulatedArea;
  readonly arrivals: Arrivals;
};

export function createAreaStore({
  saveLater,
  recorder,
  tellsKeptPages = true,
  lasts = () => 1,
}: {
  readonly saveLater: (save: () => void) => void;
  readonly recorder?: FaultRecorder;
  readonly tellsKeptPages?: boolean;
  readonly lasts?: Lasts;
}): AreaStore {
  const values: Values = new Map();
  const readers = new Map<AreaReader, Reading>();
  const saved = savedCopy(values, saveLater);
  const quota = createQuota(
    'areaIsFull',
    () => sizeOf(values),
    AREA_LIMIT,
    recorder
  );
  const changed = ({ by, key, newValue }: Change, oldValue: string | null) => {
    saved.saveSoon();
    for (const [reader, { storageArea, arrivals }] of readers)
      if (reader !== by && (tellsKeptPages || !reader.thread.isKept()))
        arrivals(() => reader.hear({ key, oldValue, newValue, storageArea }));
  };
  const put = (by: AreaReader, key: string, value: string): void => {
    const oldValue = values.get(key) ?? null;
    if (oldValue === value) return;
    const growth =
      value.length - (oldValue === null ? -key.length : oldValue.length);
    if (quota.refuses(growth))
      throw new DOMException('the area is full', 'QuotaExceededError');
    values.set(key, value);
    changed({ by, key, newValue: value }, oldValue);
  };
  return {
    openFor: (reader) => {
      const storageArea = areaFor(reader, { values, put, changed });
      const arrivals = inOrder(reader.thread, lasts);
      readers.set(reader, { storageArea, arrivals });
      reader.thread.onEnd(() => readers.delete(reader));
      return storageArea;
    },
    values: () => values,
    limitTo: quota.limitTo,
    evict: () => {
      values.clear();
      saved.saveNow();
    },
    saveNow: saved.saveNow,
    loseUnsaved: saved.loseUnsaved,
  };
}
