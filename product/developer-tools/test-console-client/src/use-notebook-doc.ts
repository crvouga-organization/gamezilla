import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import { useCreateId } from '@platform/uuid-client/solid';
import { type Accessor, createSignal, type Setter } from 'solid-js';
import type { SqlNotebookDoc } from './notebook-doc';
import { createEmptyNotebook } from './notebook-doc';
import type { NotebookStore } from './notebook-store';
import { useNotebookStoreSource } from './notebook-store-context';
import type { SqlDialect } from './sql-dialect';
import { starterSqlForDialect } from './sql-dialect';

export type NotebookDocState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly doc: SqlNotebookDoc }
  | { readonly status: 'error'; readonly message: string };

export type NotebookDocSetter = (
  next: SqlNotebookDoc | ((prev: SqlNotebookDoc) => SqlNotebookDoc)
) => void;

type LoadArgs = {
  readonly store: NotebookStore;
  readonly createId: () => string;
  readonly setState: Setter<NotebookDocState>;
  readonly id: string;
  readonly dialectValue: SqlDialect;
};

type EditorSource = {
  readonly nodeId: Accessor<string>;
  readonly dialect: Accessor<SqlDialect>;
  readonly active: Accessor<boolean>;
};

export function useNotebookDoc(args: EditorSource): {
  readonly state: Accessor<NotebookDocState>;
  readonly setDoc: NotebookDocSetter;
  readonly resetDoc: () => void;
  readonly reload: () => void;
} {
  const { nodeId, dialect } = args;
  const createId = useCreateId();
  const [attempt, setAttempt] = createSignal(0);
  const { state, setDoc } = useActiveNotebook(args, attempt, createId);
  const resetDoc = (): void => {
    const doc = createEmptyNotebook({
      nodeId: nodeId(),
      cellId: createId(),
      starterSql: starterSqlForDialect(dialect()),
    });
    setDoc(doc);
  };

  const reload = (): void => {
    setAttempt((count) => count + 1);
  };

  return { state, setDoc, resetDoc, reload };
}

function useActiveNotebook(
  source: EditorSource,
  attempt: Accessor<number>,
  createId: () => string
) {
  const { nodeId, dialect, active } = source;
  const store = useNotebookStoreSource();
  const timers = useTimers();
  const [state, setState] = createSignal<NotebookDocState>({
    status: 'loading',
  });
  const saves = notebookSaves(timers, setState);
  let editing: NotebookStore | null = null;

  createSteadyEffect(
    () =>
      active()
        ? {
            store: store(),
            id: nodeId(),
            dialectValue: dialect(),
            attempt: attempt(),
          }
        : null,
    (wanted) => {
      if (wanted === null) {
        setState({ status: 'loading' });
        return;
      }
      editing = wanted.store;
      const cancel = startLoad({
        store: wanted.store,
        createId,
        setState,
        id: wanted.id,
        dialectValue: wanted.dialectValue,
      });
      return () => {
        cancel();
        editing = null;
        saves.finish();
      };
    }
  );

  const setDoc: NotebookDocSetter = (updater) => {
    setState((prev) => {
      if (prev.status !== 'ready') return prev;
      const next = typeof updater === 'function' ? updater(prev.doc) : updater;
      if (editing === null || next.nodeId !== prev.doc.nodeId) return prev;
      saves.schedule(editing, next);
      return { status: 'ready', doc: next };
    });
  };

  return { state, setDoc };
}

function startLoad(args: LoadArgs): () => void {
  let cancelled = false;
  args.setState({ status: 'loading' });
  void loadNotebook(args, () => cancelled);
  return () => {
    cancelled = true;
  };
}

async function loadNotebook(
  args: LoadArgs,
  isCancelled: () => boolean
): Promise<void> {
  const { store, createId, setState, id, dialectValue } = args;
  try {
    const loaded = await store.load(id);
    if (isCancelled()) return;
    if (loaded !== null) {
      setState({ status: 'ready', doc: loaded });
      return;
    }
    const doc = createEmptyNotebook({
      nodeId: id,
      cellId: createId(),
      starterSql: starterSqlForDialect(dialectValue),
    });
    await store.save(doc);
    if (!isCancelled()) setState({ status: 'ready', doc });
  } catch (err) {
    if (isCancelled()) return;
    setState({
      status: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

function notebookSaves(timers: Timers, setState: Setter<NotebookDocState>) {
  let queued: { handle: unknown; run: () => void } | undefined;
  let revision = 0;
  const schedule = (store: NotebookStore, doc: SqlNotebookDoc) => {
    if (queued) timers.clearTimeout(queued.handle);
    const edit = ++revision;
    const run = () => {
      queued = undefined;
      void store.save(doc).catch((error: unknown) => {
        if (edit === revision) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : String(error),
          });
        } else {
          console.error('Unable to save a previous notebook edit', error);
        }
      });
    };
    queued = { handle: timers.setTimeout(run, 300), run };
  };
  const finish = () => {
    revision++;
    if (!queued) return;
    timers.clearTimeout(queued.handle);
    queued.run();
  };
  return { schedule, finish };
}
