import { readUtf8, writeUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import type { SqlNotebookDoc } from './notebook-doc';
import { decodeNotebookDoc, encodeNotebookDoc } from './notebook-doc';

export type NotebookStore = {
  load(nodeId: string): Promise<SqlNotebookDoc | null>;
  save(doc: SqlNotebookDoc): Promise<void>;
  clear(nodeId: string): Promise<void>;
};

const operations = new WeakMap<ObjectStore, Map<string, Promise<void>>>();

function inOrder<T>(
  store: ObjectStore,
  node: string,
  action: () => Promise<T>
): Promise<T> {
  const queue = operations.get(store) ?? new Map<string, Promise<void>>();
  operations.set(store, queue);
  const previous = queue.get(node) ?? Promise.resolve();
  const result = previous.then(action);
  const done = () => {
    if (queue.get(node) === tail) queue.delete(node);
  };
  const tail = result.then(done, done);
  queue.set(node, tail);
  return result;
}

export function createNotebookStore(store: ObjectStore): NotebookStore {
  return {
    load: (nodeId) =>
      inOrder(store, nodeId, async () => {
        const raw = await readUtf8(store, notebookKey(nodeId));
        if (raw === null) return null;
        return decodeNotebookDoc(raw, nodeId);
      }),
    save: (doc) =>
      inOrder(store, doc.nodeId, () =>
        writeUtf8(
          store,
          notebookKey(doc.nodeId),
          encodeNotebookDoc(doc),
          'application/json'
        )
      ),
    clear: (nodeId) =>
      inOrder(store, nodeId, () => store.delete(notebookKey(nodeId))),
  };
}

function notebookKey(nodeId: string): string {
  return `${nodeId}.json`;
}
