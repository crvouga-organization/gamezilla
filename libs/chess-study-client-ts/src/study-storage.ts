import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import {
  type KvStateSetter,
  useKvOptional,
} from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import type { KvStateCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { createSignal, onCleanup } from 'solid-js';
import type { Entry } from './study-book';

const studyKey = asKeyword('chess.study/lines-v1');
type Book = readonly Entry[];

function useStudyLoader(
  kv: Kv | undefined,
  accept: (book: Book) => void,
  studyCodec: KvStateCodec<Book>
) {
  let loaded = !kv;
  const [ready, setReady] = createSignal(loaded);
  const [loadFailed, setLoadFailed] = createSignal(false);
  let disposed = false;
  const isDisposed = () => disposed;
  let loading = false;
  onCleanup(() => {
    disposed = true;
  });
  async function load() {
    if (!kv || disposed || loading || loaded) return;
    loading = true;
    try {
      const record = await kv.get(studyKey);
      if (isDisposed()) return;
      const book = record === null ? [] : studyCodec.decode(record);
      if (!book) {
        setLoadFailed(true);
        return;
      }
      accept(book);
      loaded = true;
      setLoadFailed(false);
      setReady(true);
    } catch {
      if (!isDisposed()) setLoadFailed(true);
    } finally {
      loading = false;
    }
  }
  queueMicrotask(() => void load());
  return {
    ready,
    loadFailed,
    retryLoad: () => void load(),
    active: () => !disposed && loaded,
  };
}

function useStudyPersistence(studyCodec: KvStateCodec<Book>) {
  const kv = useKvOptional();
  let latest: Book = [];
  const [entries, setEntries] = createSignal(latest);
  const [saveFailed, setSaveFailed] = createSignal(false);
  const accept = (book: Book) => {
    latest = book;
    setEntries(book);
  };
  const { active, ...load } = useStudyLoader(kv, accept, studyCodec);
  let pending: Promise<boolean> | undefined;
  async function save(storage: Kv) {
    try {
      await storage.put(studyKey, studyCodec.encode(latest));
      return true;
    } catch {
      return false;
    }
  }
  const retrySave = () => {
    if (!kv || !active()) return;
    const request = save(kv);
    pending = request;
    void request.then((ok) => {
      if (active() && request === pending) setSaveFailed(!ok);
    });
  };
  const persist: KvStateSetter<Book> = (update) => {
    if (!active()) return;
    const next = typeof update === 'function' ? update(latest) : update;
    if (next === latest) return;
    accept(next);
    retrySave();
  };
  const finish = (exit: () => void, warn: () => void) => {
    const request = pending;
    if (!request) {
      exit();
      return;
    }
    void request.then((ok) => {
      if (!active() || request !== pending) return;
      if (ok) exit();
      else warn();
    });
  };
  return {
    ...load,
    persistent: !!kv,
    entries,
    latestEntries: () => latest,
    persist,
    retrySave,
    saveFailed,
    finish,
  };
}

export function useStudyStorage(studyCodec: KvStateCodec<Book>) {
  const { persist, ...storage } = useStudyPersistence(studyCodec);
  const removals: { entry: Entry; index: number }[] = [];
  const [lastRemoved, setLastRemoved] = createSignal<Entry>();
  const write: KvStateSetter<readonly Entry[]> = (update) => {
    removals.length = 0;
    setLastRemoved(undefined);
    persist(update);
  };
  const remove = (entry: Entry) =>
    persist((book) => {
      const index = book.indexOf(entry);
      if (index < 0) return book;
      removals.push({ entry, index });
      setLastRemoved(entry);
      return book.filter((_, i) => i !== index);
    });
  const undoRemoval = () => {
    const last = removals.pop();
    if (!last) return;
    setLastRemoved(removals.at(-1)?.entry);
    persist((book) => [
      ...book.slice(0, last.index),
      last.entry,
      ...book.slice(last.index),
    ]);
  };
  return { write, ...storage, remove, undoRemoval, lastRemoved };
}
