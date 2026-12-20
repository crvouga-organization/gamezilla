import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  type ParentProps,
  useContext,
} from 'solid-js';
import type { NotebookStore } from './notebook-store';
import { createNotebookStore } from './notebook-store';

const Ctx = createContext<Accessor<NotebookStore> | null>(null);

export function NotebookStoreProvider(
  props: ParentProps<{ readonly store?: ObjectStore | undefined }>
): JSX.Element {
  const store = createMemo(() =>
    createNotebookStore(props.store ?? new ObjectStoreImplInMemory())
  );
  return <Ctx value={store}>{props.children}</Ctx>;
}

export function useNotebookStoreSource(): Accessor<NotebookStore> {
  const v = useContext(Ctx);
  if (v === null) {
    throw new Error(
      'useNotebookStore: provider missing — mount NotebookStoreProvider'
    );
  }
  return v;
}

export function useNotebookStore(): NotebookStore {
  const store = useNotebookStoreSource();
  return {
    load: (nodeId) => store().load(nodeId),
    save: (doc) => store().save(doc),
    clear: (nodeId) => store().clear(nodeId),
  };
}
