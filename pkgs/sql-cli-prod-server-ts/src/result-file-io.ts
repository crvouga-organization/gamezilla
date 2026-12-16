import { createNodeFsObjectStore } from '@pkgs/object-store-node-fs-server-ts/impl-node-fs';
import { wallNodeFs } from '@pkgs/object-store-node-fs-server-ts/wall-node-fs';
import { writeUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';

export const SEALED_RESULT_FILE = 'result.sealed';

export function writeSealedResult(dir: string, sealed: string): Promise<void> {
  const store = createNodeFsObjectStore({
    rootDir: dir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  return writeUtf8(store, SEALED_RESULT_FILE, sealed);
}
