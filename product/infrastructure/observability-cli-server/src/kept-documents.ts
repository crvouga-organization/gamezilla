import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { readBytes } from '@platform/object-store-shared/helpers';
import { ObjectStoreWithPrefix } from '@platform/object-store-shared/impl-with-prefix';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { isRawDocumentKey } from '@platform/observability-archive-shared/telemetry-archive-keys';

export const KEPT_DOCUMENTS_DIR = 'OBS_KEPT_DOCUMENTS_DIR';

/**
 * Reads each raw telemetry document once for a run of several queries. A raw
 * document never changes after it is written, so a kept one is always right.
 * Hourly summaries can be rewritten and listings grow, so neither is kept.
 */
export function keepRawDocuments(
  archive: ObjectStore,
  kept: ObjectStore
): ObjectStore {
  const store: ObjectStore = {
    get: async (key) => {
      if (!isRawDocumentKey(key)) return archive.get(key);
      const held = await kept.get(key).catch(() => null);
      if (held !== null) return held;
      const found = await archive.get(key);
      if (found === null) return null;
      const bytes = await readBytes(found.body);
      await kept.put(key, bytes, found.contentType).catch(() => undefined);
      return {
        body: new Blob([bytes.slice()]).stream(),
        contentType: found.contentType,
        size: bytes.byteLength,
      };
    },
    put: (key, bytes, contentType, expected) =>
      archive.put(key, bytes, contentType, expected),
    head: (key) => archive.head(key),
    delete: (key) => archive.delete(key),
    deleteMany: (keys) => archive.deleteMany(keys),
    getUri: (key) => archive.getUri(key),
    listKeys: (prefix, signal) => archive.listKeys(prefix, signal),
    withPrefix: (prefix) => new ObjectStoreWithPrefix(store, prefix),
  };
  return store;
}

export function archiveWithKeptDocuments(
  archive: ObjectStore | null,
  rootDir: string | undefined
): ObjectStore | null {
  if (archive === null || rootDir === undefined || rootDir === '')
    return archive;
  return keepRawDocuments(
    archive,
    createNodeFsObjectStore({ rootDir, fs: wallNodeFs(), layout: 'tree' })
  );
}
