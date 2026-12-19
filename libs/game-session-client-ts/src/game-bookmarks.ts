import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';

type Bookmark = { owner: string; id: string };
type Change = Bookmark & { active: boolean | undefined };
const key = asKeyword('game.archive/bookmarks-v1');
const codec = jsonKvCodec(
  asKeyword('game.archive/entries'),
  (value): value is readonly unknown[] => Array.isArray(value)
);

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

async function readBookmarks(storage: Kv) {
  const record = await storage.get(key);
  return record ? (codec.decode(record) ?? []).filter(isBookmark) : [];
}

function loadBookmarks(kv: Kv | undefined) {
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
      const rows = await readBookmarks(storage);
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

async function saveToggle(kv: Kv, bookmark: Change, loaded: Promise<boolean>) {
  return kv.tx(async (tx) => {
    if (!(await loaded)) return null;
    const rows = await readBookmarks(tx);
    const next = exceptBookmark(rows, bookmark);
    if (bookmark.active ?? next.length === rows.length) next.push(bookmark);
    const entries = next.map(({ owner, id }) => ({ owner, id }));
    await tx.put(key, codec.encode(entries));
    return entries;
  });
}

export function useGameBookmarks(owner: Accessor<string>) {
  const kv = useKvOptional();
  const load = loadBookmarks(kv);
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
      const changes = await saveToggle(storage, entry, loaded);
      if (!changes) return;
      setSaved(changes);
      setFailures((previous) => exceptBookmark(previous, entry));
    } catch {
      setFailures((previous) => [...exceptBookmark(previous, entry), entry]);
    } finally {
      setPending((rows) => rows.filter((row) => row !== entry));
    }
  }

  return {
    has: (id: string) => selected().has(id),
    ids: createMemo((): readonly string[] => [...selected()]),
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
