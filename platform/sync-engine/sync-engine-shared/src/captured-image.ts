import { present } from '@platform/assert-shared/present';
import type { MutationDb } from './mutations-types';
import type { QueryRow } from './v2';

export type WriteCaptureSnapshot = {
  readonly tables: readonly string[];
  readonly ids: Readonly<Record<string, readonly string[]>>;
  readonly images: Readonly<Record<string, readonly QueryRow[]>>;
};

export type WriteCaptureBag = {
  readonly touch: (table: string) => void;
  readonly addIds: (table: string, rows: readonly QueryRow[]) => void;
  readonly addImages: (table: string, rows: readonly QueryRow[]) => void;
  readonly snapshot: () => WriteCaptureSnapshot;
};

type CapturedImagePatch = Readonly<Partial<QueryRow>>;

export type CapturedImageStore = {
  readonly has: (table: string, id: string) => boolean;
  readonly patch: (
    table: string,
    id: string,
    patch: CapturedImagePatch
  ) => void;
};

const CAPTURED_IMAGE_TOKEN_SYMBOL = Symbol.for(
  '@platform/sync-engine-shared/captured-image-token'
);

const CAPTURED_IMAGES = new WeakMap<object, CapturedImageStore>();

function resolveCapturedImageStore(tx: object): CapturedImageStore | undefined {
  const token: unknown = Reflect.get(tx, CAPTURED_IMAGE_TOKEN_SYMBOL);
  if (typeof token === 'object' && token !== null) {
    const store = CAPTURED_IMAGES.get(token);
    if (store !== undefined) return store;
  }
  return CAPTURED_IMAGES.get(tx);
}

export function bindCapturedImageStore(
  tx: MutationDb,
  store: CapturedImageStore
): void {
  CAPTURED_IMAGES.set(tx, store);
  Reflect.set(tx, CAPTURED_IMAGE_TOKEN_SYMBOL, tx);
}

export function hasCapturedImage(
  tx: MutationDb,
  table: string,
  id: string
): boolean {
  return resolveCapturedImageStore(tx)?.has(table, id) ?? false;
}

export function patchCapturedImage(
  tx: MutationDb,
  table: string,
  id: string,
  patch: CapturedImagePatch
): void {
  resolveCapturedImageStore(tx)?.patch(table, id, patch);
}

function getOrCreateSet(map: Map<string, Set<string>>, key: string) {
  let set = map.get(key);
  if (set === undefined) {
    set = new Set();
    map.set(key, set);
  }
  return set;
}

function getOrCreateMap(map: Map<string, Map<string, QueryRow>>, key: string) {
  let rows = map.get(key);
  if (rows === undefined) {
    rows = new Map();
    map.set(key, rows);
  }
  return rows;
}

export function createWriteCaptureStore(): {
  readonly bag: WriteCaptureBag;
  readonly images: CapturedImageStore;
} {
  const tableSet = new Set<string>();
  const idSets = new Map<string, Set<string>>();
  const imageMaps = new Map<string, Map<string, QueryRow>>();

  const bag: WriteCaptureBag = {
    touch(table) {
      tableSet.add(table);
    },
    addIds(table, rows) {
      tableSet.add(table);
      const ids = getOrCreateSet(idSets, table);
      for (const row of rows) {
        const id = row['id'];
        if (typeof id === 'string' && id.length > 0) ids.add(id);
      }
    },
    addImages(table, rows) {
      tableSet.add(table);
      const ids = getOrCreateSet(idSets, table);
      const images = getOrCreateMap(imageMaps, table);
      for (const row of rows) {
        const id = row['id'];
        if (typeof id === 'string' && id.length > 0) {
          ids.add(id);
          images.set(id, { ...row });
        }
      }
    },
    snapshot() {
      const tables = [...tableSet].sort();
      const ids: Record<string, string[]> = {};
      const images: Record<string, QueryRow[]> = {};
      for (const table of tables) {
        const idSet = idSets.get(table);
        if (idSet !== undefined && idSet.size > 0)
          ids[table] = [...idSet].sort();
        const img = imageMaps.get(table);
        if (img !== undefined && img.size > 0) {
          images[table] = [...img.keys()]
            .sort()
            .map((id) => ({ ...present(img.get(id), 'image row') }));
        }
      }
      return { tables, ids, images };
    },
  };

  const images: CapturedImageStore = {
    has: (table, id) => imageMaps.get(table)?.has(id) ?? false,
    patch(table, id, patch) {
      const tableImages = imageMaps.get(table);
      const existing = tableImages?.get(id);
      if (tableImages === undefined || existing === undefined) return;
      tableImages.set(id, { ...existing, ...patch, id });
    },
  };

  return { bag, images };
}

export function createWriteCaptureBag(): WriteCaptureBag {
  return createWriteCaptureStore().bag;
}
