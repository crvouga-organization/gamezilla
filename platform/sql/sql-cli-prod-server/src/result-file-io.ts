import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { readUtf8, writeUtf8 } from '@platform/object-store-shared/helpers';

const SEALED_RESULT_FILE = 'result.sealed';

function resultStore(dir: string) {
  return createNodeFsObjectStore({
    rootDir: dir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
}

export function writeSealedResult(dir: string, sealed: string): Promise<void> {
  return writeUtf8(resultStore(dir), SEALED_RESULT_FILE, sealed);
}

export async function readSealedResult(dir: string): Promise<string> {
  const store = resultStore(dir);
  const keys = await store.listKeys();
  if (keys.length === 0) throw new Error('The run produced no result.');
  if (keys.length !== 1 || keys[0] !== SEALED_RESULT_FILE)
    throw new Error('Expected one sealed SQL result.');
  const text = await readUtf8(store, SEALED_RESULT_FILE);
  if (!text) throw new Error('The run produced no result.');
  return text;
}
