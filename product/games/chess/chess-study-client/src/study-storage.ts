import { asKeyword } from '@platform/keyword-shared/keyword';
import { type KvStateSetter, useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import type { KvStateCodec } from '@platform/kv-shared/kv-state-codec';
import { usePendingOperation } from '@platform/ui-semantic-client/semantic-action';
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
  let loading = false;
  onCleanup(() => {
    disposed = true;
  });
  async function load() {
    if (!kv || disposed || loading || loaded) return;
    loading = true;
    try {
      const record = await kv.get(studyKey);
      if (disposed) return;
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
      if (!disposed) setLoadFailed(true);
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

async function saveStudy(
  storage: Kv,
  codec: KvStateCodec<Book>,
  entries: Book
) {
  try {
    await storage.put(studyKey, codec.encode(entries));
    return true;
  } catch {
    return false;
  }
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
  const [unsaved, setUnsaved] = createSignal(false);
  const discard = () => {
    pending = undefined;
    setUnsaved(false);
  };
  usePendingOperation(unsaved, discard);
  const retrySave = () => {
    if (!kv || !active()) return;
    const request = saveStudy(kv, studyCodec, latest);
    pending = request;
    setUnsaved(true);
    void request.then((ok) => {
      if (!active() || request !== pending) return;
      setSaveFailed(!ok);
      setUnsaved(!ok);
    });
  };
  const persist: KvStateSetter<Book> = (update) => {
    if (!active()) return;
    const next = typeof update === 'function' ? update(latest) : update;
    if (next === latest) return;
    accept(next);
    retrySave();
  };
  let finishing: Promise<boolean> | undefined;
  const finish = (exit: () => void, warn: () => void) => {
    const request = pending;
    if (!request) return exit();
    if (request === finishing) return;
    finishing = request;
    void request.then((ok) => {
      if (finishing === request) finishing = undefined;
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
    discard,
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
