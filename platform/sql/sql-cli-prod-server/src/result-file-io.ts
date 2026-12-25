import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { writeUtf8 } from '@platform/object-store-shared/helpers';

const SEALED_RESULT_FILE = 'result.sealed';

export function writeSealedResult(dir: string, sealed: string): Promise<void> {
  const store = createNodeFsObjectStore({
    rootDir: dir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  return writeUtf8(store, SEALED_RESULT_FILE, sealed);
}
