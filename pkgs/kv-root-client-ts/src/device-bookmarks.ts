import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import { useKvOptional } from './solid';

type Bookmark = { owner: string; id: string };
type Change = Bookmark & { active: boolean | undefined };
function bookmarkStorage(key: Keyword, attribute: Keyword) {
  const codec = jsonKvCodec(attribute, (value): value is readonly unknown[] =>
    Array.isArray(value)
  );

  return {
    async read(storage: Kv) {
      const record = await storage.get(key);
      return record ? (codec.decode(record) ?? []).filter(isBookmark) : [];
    },
    write(storage: Kv, entries: readonly Bookmark[]) {
      return storage.put(key, codec.encode(entries));
    },
  };
}

type BookmarkStorage = ReturnType<typeof bookmarkStorage>;

function valid(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isBookmark(value: unknown): value is Bookmark {
  return (
    !!value &&
    typeof value === 'object' &&
    'owner' in value &&
    valid(value.owner) &&
    'id' in value &&
    valid(value.id)
  );
}

function selection(
  actor: string,
  bookmarks: readonly Bookmark[],
  pending: readonly Change[]
) {
  const result = new Set<string>();
  for (const row of bookmarks) {
    if (row.owner === actor) result.add(row.id);
  }
  for (const row of pending) {
    if (row.owner !== actor) continue;
    if (row.active ?? !result.has(row.id)) result.add(row.id);
    else result.delete(row.id);
  }
  return result;
}

function loadBookmarks(kv: Kv | undefined, collection: BookmarkStorage) {
  const [initial, setInitial] = createSignal<Bookmark[]>([]);
  const [ready, setReady] = createSignal(!kv);
  const [loadFailed, setLoadFailed] = createSignal(!kv);
  let blocked = !kv;
  let disposed = false;
  let loading = false;
  onCleanup(() => {
    disposed = true;
  });

  async function read(storage: Kv) {
    loading = true;
    try {
      const rows = await collection.read(storage);
      if (!disposed) setInitial(rows);
      blocked = false;
      return true;
    } catch {
      blocked = true;
      if (!disposed) setLoadFailed(true);
      return false;
    } finally {
      loading = false;
      if (!disposed) setReady(true);
    }
  }

  let loaded = kv ? read(kv) : Promise.resolve(false);
  return {
    initial,
    ready,
    loadFailed,
    available: () => (blocked || disposed ? null : loaded),
    retry() {
      if (!kv || !blocked || loading || disposed) return;
      setReady(false);
      setLoadFailed(false);
      loaded = read(kv);
    },
  };
}

function exceptBookmark(rows: readonly Bookmark[], bookmark: Bookmark) {
  return rows.filter(
    (row) => row.owner !== bookmark.owner || row.id !== bookmark.id
  );
}

async function saveToggle(
  collection: BookmarkStorage,
  kv: Kv,
  bookmark: Change,
  loaded: Promise<boolean>
) {
  return kv.tx(async (tx) => {
    if (!(await loaded)) return null;
    const rows = await collection.read(tx);
    const next = exceptBookmark(rows, bookmark);
    if (bookmark.active ?? next.length === rows.length) next.push(bookmark);
    const entries = next.map(({ owner, id }) => ({ owner, id }));
    await collection.write(tx, entries);
    return entries;
  });
}

export function useDeviceBookmarks(
  owner: Accessor<string>,
  key: Keyword,
  attribute: Keyword
) {
  const collection = bookmarkStorage(key, attribute);
  const kv = useKvOptional();
  const load = loadBookmarks(kv, collection);
  const [saved, setSaved] = createSignal<Bookmark[]>();
  const [pending, setPending] = createSignal<Change[]>([]);
  const [failures, setFailures] = createSignal<Bookmark[]>([]);
  const entries = createMemo(() => saved() ?? load.initial());
  const selected = createMemo(() => selection(owner(), entries(), pending()));

  async function persist(storage: Kv, entry: Change, loaded: Promise<boolean>) {
    setPending((rows) => {
      if (load.ready())
        entry.active = !selection(entry.owner, entries(), rows).has(entry.id);
      return [...rows, entry];
    });
    try {
      const changes = await saveToggle(collection, storage, entry, loaded);
      if (!changes) return;
      setSaved(changes);
      setFailures((previous) => exceptBookmark(previous, entry));
    } catch {
      setFailures((previous) => [...exceptBookmark(previous, entry), entry]);
    } finally {
      setPending((rows) => rows.filter((row) => row !== entry));
    }
  }

  const ids = createMemo((): readonly string[] => [...selected()]);

  return {
    available: kv !== undefined,
    has: (id: string) => selected().has(id),
    ids,
    ready: load.ready,
    loadFailed: load.loadFailed,
    retry: load.retry,
    failed: (matches?: (id: string) => boolean) =>
      !kv ||
      failures().some(
        (row) => row.owner === owner() && (!matches || matches(row.id))
      ),
    toggle(id: string) {
      const actor = owner();
      const loaded = load.available();
      if (kv && loaded !== null && valid(actor) && valid(id))
        void persist(kv, { owner: actor, id, active: undefined }, loaded);
    },
  };
}
